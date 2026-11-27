/**
 * check-pool.ts — 诊断池子状态
 *
 * 显示池子配置、vault 余额、用户质押信息、奖励计算。
 * 用于排查 "InsufficientRewardVaultBalance" 等问题。
 *
 * 用法：
 *   npx tsx scripts/check-pool.ts <池子地址>
 */
import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { getAccount, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { AnchorStakingToken } from "../target/types/anchor_staking_token";

const VAULT_AUTHORITY_SEED = "vault_authority";
const USER_STAKE_SEED = "user_stake";

async function main() {
  const poolAddress = process.argv[2];
  if (!poolAddress) {
    console.error("用法: npx tsx scripts/check-pool.ts <池子地址>");
    process.exit(1);
  }

  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.AnchorStakingToken as Program<AnchorStakingToken>;
  const wallet = (provider.wallet as anchor.Wallet).payer;
  const connection = provider.connection;

  const poolState = new PublicKey(poolAddress);

  console.log("═".repeat(60));
  console.log("池子诊断 / Pool Diagnostics");
  console.log("═".repeat(60));
  console.log("钱包:", wallet.publicKey.toBase58());
  console.log("池子:", poolState.toBase58());
  console.log();

  // 读取池子状态
  const pool = await program.account.poolState.fetch(poolState);
  console.log("── 池子配置 ──");
  console.log("Admin:", pool.admin.toBase58());
  console.log("Staking Mint:", pool.stakingMint.toBase58());
  console.log("Reward Mint:", pool.rewardMint.toBase58());
  console.log("Reward Rate (per token per second):", pool.rewardRatePerSecond.toString());
  console.log("Min Stake Duration (秒):", pool.minStakeDuration.toString());
  console.log("Paused:", pool.paused);
  console.log("Total Staked:", pool.totalStaked.toString());
  console.log("acc_reward_per_share:", pool.accRewardPerShare.toString());
  console.log("last_reward_time:", pool.lastRewardTime.toString());
  console.log();

  // 推导 vault
  const [vaultAuthority] = PublicKey.findProgramAddressSync(
    [Buffer.from(VAULT_AUTHORITY_SEED), poolState.toBuffer()],
    program.programId,
  );
  const stakingVaultAddr = getAssociatedTokenAddressSync(pool.stakingMint, vaultAuthority, true);
  const rewardVaultAddr = getAssociatedTokenAddressSync(pool.rewardMint, vaultAuthority, true);

  console.log("── Vault 信息 ──");
  console.log("Vault Authority PDA:", vaultAuthority.toBase58());
  console.log("Staking Vault:", stakingVaultAddr.toBase58());
  console.log("Reward Vault:", rewardVaultAddr.toBase58());

  // 读取 vault 余额
  let stakingVaultBal = 0;
  let rewardVaultBal = 0;
  try {
    const sv = await getAccount(connection, stakingVaultAddr);
    stakingVaultBal = Number(sv.amount);
    console.log("Staking Vault 余额:", stakingVaultBal);
  } catch {
    console.log("Staking Vault 余额: 0 (账户不存在)");
  }
  try {
    const rv = await getAccount(connection, rewardVaultAddr);
    rewardVaultBal = Number(rv.amount);
    console.log("Reward Vault 余额:", rewardVaultBal);
  } catch {
    console.log("Reward Vault 余额: 0 (账户不存在)");
  }
  console.log();

  // 检查 pool_state 中存储的 vault 是否与推导的一致
  console.log("── Vault 地址一致性检查 ──");
  console.log(
    "pool.staking_vault == 推导?",
    pool.stakingVault.toBase58() === stakingVaultAddr.toBase58() ? "✓" : "✗ 不一致!",
  );
  console.log(
    "pool.reward_vault == 推导?",
    pool.rewardVault.toBase58() === rewardVaultAddr.toBase58() ? "✓" : "✗ 不一致!",
  );
  console.log();

  // 用户质押信息
  console.log("── 当前钱包的质押信息 ──");
  const [userStakePda] = PublicKey.findProgramAddressSync(
    [Buffer.from(USER_STAKE_SEED), poolState.toBuffer(), wallet.publicKey.toBuffer()],
    program.programId,
  );
  console.log("UserStake PDA:", userStakePda.toBase58());

  try {
    const us = await program.account.userStake.fetch(userStakePda);
    const userAmount = Number(us.amount);
    const pendingReward = Number(us.pendingReward);
    const rewardDebt = Number(us.rewardDebt);

    console.log("已质押:", userAmount);
    console.log("待领取奖励:", pendingReward);
    console.log("奖励债务:", rewardDebt);
    console.log("last_stake_time:", us.lastStakeTime.toString());
    console.log();

    // 奖励分析
    const rate = Number(pool.rewardRatePerSecond);
    const now = Math.floor(Date.now() / 1000);
    const lastTime = Number(pool.lastRewardTime);
    const elapsed = now - lastTime;
    const totalStaked = Number(pool.totalStaked);

    console.log("── 奖励分析 ──");
    console.log("当前时间:", now);
    console.log("距上次结算:", elapsed, "秒");
    console.log();

    if (totalStaked > 0 && rate > 0) {
      const rewardPerSecond = rate * userAmount;
      console.log(`每秒奖励: ${rate} × ${userAmount} = ${rewardPerSecond} reward/秒`);
      console.log(`已累积 pending: ${pendingReward}`);

      // 估算 vault 可持续时间
      if (rewardPerSecond > 0) {
        const secondsRemaining = rewardVaultBal / rewardPerSecond;
        console.log(
          `Reward Vault 可持续: ${secondsRemaining.toFixed(0)} 秒 (${(secondsRemaining / 60).toFixed(1)} 分钟)`,
        );
        if (secondsRemaining < 60) {
          console.log("⚠ 警告: Reward Vault 不足 1 分钟，claim 可能失败!");
          console.log(
            `  建议充值至少: ${rewardPerSecond * 3600} (1小时) 或 ${rewardPerSecond * 86400} (1天)`,
          );
        }
      }
    }
  } catch {
    console.log("用户未在此池子质押过");
  }

  console.log();
  console.log("═".repeat(60));
}

main().catch((e) => {
  console.error("错误:", e.message);
  process.exit(1);
});
