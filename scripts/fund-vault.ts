/**
 * fund-vault.ts — 给池子的 reward vault 充值
 *
 * 用途：为指定 RewardConfig 增加 Free Budget；不会自动 Resume。
 *
 * 前提：钱包需要有足够的 reward token（用 mint-tokens.ts 铸造）
 *
 * 用法（数量为人类可读 token 数，脚本自动乘以 10^decimals）：
 *   ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 ANCHOR_WALLET=<钱包路径> pnpm fund-vault <池子地址> <rewardMint地址> [数量]
 */
import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { getAssociatedTokenAddressSync, getAccount, getMint } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { AnchorStakingToken } from "../target/types/anchor_staking_token";
import { findRewardConfig, findVaultAuthority } from "../shared/pda";
import { assertIsolatedLocalRpc, toRawAmount } from "./setup-pool-options";

async function main() {
  assertIsolatedLocalRpc(process.env.ANCHOR_PROVIDER_URL);
  const poolAddress = process.argv[2];
  const rewardMintStr = process.argv[3];
  const humanAmount = process.argv[4] ?? "1800000";

  if (!poolAddress || !rewardMintStr) {
    console.error("用法: pnpm fund-vault <池子地址> <rewardMint地址> [数量]");
    process.exit(1);
  }

  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.AnchorStakingToken as Program<AnchorStakingToken>;
  const wallet = (provider.wallet as anchor.Wallet).payer;
  const connection = provider.connection;
  assertIsolatedLocalRpc(connection.rpcEndpoint);

  const poolState = new PublicKey(poolAddress);
  const rewardMint = new PublicKey(rewardMintStr);

  // 自动获取 mint 精度
  const mintInfo = await getMint(connection, rewardMint);
  const decimals = mintInfo.decimals;
  const amount = toRawAmount(humanAmount, decimals, "充值数量");
  if (amount === 0n) throw new Error("充值数量必须大于 0");

  console.log("钱包:", wallet.publicKey.toBase58());
  console.log("池子:", poolState.toBase58());
  console.log(`精度: ${decimals} 位小数`);
  console.log(`充值数量: ${humanAmount} tokens (${amount} raw)\n`);

  // 推导 vault authority PDA
  const [vaultAuthority] = findVaultAuthority(poolState, program.programId);
  const [rewardConfig] = findRewardConfig(poolState, rewardMint, program.programId);
  const pool = await program.account.poolState.fetch(poolState);
  const config = await program.account.rewardConfig.fetch(rewardConfig);
  if (!config.pool.equals(poolState) || !config.rewardMint.equals(rewardMint)) {
    throw new Error("RewardConfig 与池子或 Mint 不匹配");
  }
  const allConfigs = await program.account.rewardConfig.all([
    { memcmp: { offset: 8, bytes: poolState.toBase58() } },
  ]);
  if (allConfigs.length !== pool.rewardCount)
    throw new Error("RewardConfig 数量与 PoolState 不一致");
  const otherConfigs = allConfigs
    .filter(({ publicKey }) => !publicKey.equals(rewardConfig))
    .map(({ publicKey }) => ({ pubkey: publicKey, isWritable: true, isSigner: false }));

  // 推导 reward vault ATA
  const rewardVault = getAssociatedTokenAddressSync(rewardMint, vaultAuthority, true);
  if (!config.rewardVault.equals(rewardVault)) throw new Error("Reward Vault 地址不匹配");

  // 检查 reward vault 是否存在
  try {
    await getAccount(connection, rewardVault);
  } catch {
    console.error("错误: reward vault 不存在，请先创建池子");
    process.exit(1);
  }

  // 检查钱包余额
  const walletAta = getAssociatedTokenAddressSync(rewardMint, wallet.publicKey);
  try {
    const bal = await getAccount(connection, walletAta);
    console.log(`钱包 reward 原始余额: ${bal.amount}`);
    if (bal.amount < amount) throw new Error(`余额不足：需要 ${amount}，当前 ${bal.amount}`);
  } catch {
    throw new Error("钱包奖励 ATA 不存在或余额不足");
  }

  // 调用 fundRewardVault 指令
  console.log("\n充值中...");
  await program.methods
    .fundRewardVault(new anchor.BN(amount.toString()))
    .accounts({
      funder: wallet.publicKey,
      poolState,
      rewardConfig,
      funderRewardTokenAccount: walletAta,
      rewardVault,
      tokenProgram: anchor.utils.token.TOKEN_PROGRAM_ID,
    })
    .remainingAccounts(otherConfigs)
    .rpc();

  // 验证
  const vaultAcc = await getAccount(connection, rewardVault);
  console.log("\n充值成功！");
  console.log(`Reward Vault 原始余额: ${vaultAcc.amount}`);
  console.log("资金到账不自动 Resume，请由管理员显式恢复池子。");
}

main().catch((e) => {
  console.error("错误:", e.message);
  process.exit(1);
});
