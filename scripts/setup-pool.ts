/** 隔离 Localnet 建池：Mint/ATA → Pool → RewardConfig → Fund → Resume → 可选 Stake。 */
import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createAssociatedTokenAccount,
  createMint,
  getAccount,
  mintTo,
} from "@solana/spl-token";
import { Keypair, SystemProgram, SYSVAR_RENT_PUBKEY } from "@solana/web3.js";
import type { AnchorStakingToken } from "../target/types/anchor_staking_token";
import {
  findRewardConfig,
  findRewardVault,
  findStakingVault,
  findUserReward,
  findUserStake,
  findVaultAuthority,
} from "../shared/pda";
import {
  assertIsolatedLocalRpc,
  assertP2AWritableAccounts,
  parseSetupPoolArgs,
  toRawAmount,
} from "./setup-pool-options";

async function main() {
  // 在创建任何账户前校验 RPC 与参数，失败时不会产生链上副作用。
  assertIsolatedLocalRpc(process.env.ANCHOR_PROVIDER_URL);
  const opts = parseSetupPoolArgs(process.argv.slice(2));
  const stakeRaw = toRawAmount(opts.stake, opts.decimals, "--stake");
  const fundRaw = toRawAmount(opts.fund, opts.decimals, "--fund");
  const unit = 10n ** BigInt(opts.decimals);

  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.AnchorStakingToken as Program<AnchorStakingToken>;
  for (const [account, size] of [
    ["PoolState", 193],
    ["RewardConfig", 225],
  ] as const) {
    const name = program.idl.accounts?.find(
      (entry) => entry.name.replace(/_/g, "").toLowerCase() === account.toLowerCase(),
    )?.name;
    if (!name || program.coder.accounts.size(name) !== size) {
      throw new Error(`IDL 中 ${account} 布局不是 P2-A；请先运行 anchor build`);
    }
  }
  assertP2AWritableAccounts(program.rawIdl.instructions);
  const wallet = (provider.wallet as anchor.Wallet).payer;
  const connection = provider.connection;
  assertIsolatedLocalRpc(connection.rpcEndpoint);
  const deployedProgram = await connection.getAccountInfo(program.programId);
  if (!deployedProgram?.executable)
    throw new Error("隔离 RPC 上尚未部署此 Program；未创建测试 Mint");
  const poolState = Keypair.generate();
  const [vaultAuthority] = findVaultAuthority(poolState.publicKey, program.programId);

  console.log("RPC:", provider.connection.rpcEndpoint);
  console.log("管理员:", wallet.publicKey.toBase58());
  console.log("Program ID:", program.programId.toBase58());

  const stakingMint = await createMint(connection, wallet, wallet.publicKey, null, opts.decimals);
  const rewardMint = await createMint(connection, wallet, wallet.publicKey, null, opts.decimals);
  const stakingVault = findStakingVault(stakingMint, vaultAuthority);
  const rewardVault = findRewardVault(rewardMint, vaultAuthority);
  const [rewardConfig] = findRewardConfig(poolState.publicKey, rewardMint, program.programId);
  const [userStake] = findUserStake(poolState.publicKey, wallet.publicKey, program.programId);
  const [userRewardEntry] = findUserReward(wallet.publicKey, rewardConfig, program.programId);

  const stakingAta = await createAssociatedTokenAccount(
    connection,
    wallet,
    stakingMint,
    wallet.publicKey,
  );
  const rewardAta = await createAssociatedTokenAccount(
    connection,
    wallet,
    rewardMint,
    wallet.publicKey,
  );
  await mintTo(connection, wallet, stakingMint, stakingAta, wallet, stakeRaw + 5_000n * unit);
  await mintTo(connection, wallet, rewardMint, rewardAta, wallet, fundRaw + 50_000n * unit);

  await program.methods
    .initializePool(new anchor.BN(opts.lock))
    .accounts({
      admin: wallet.publicKey,
      poolState: poolState.publicKey,
      stakingMint,
      vaultAuthority,
      stakingVault,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .signers([poolState])
    .rpc();

  await program.methods
    .addReward(new anchor.BN(opts.rate.toString()))
    .accounts({
      admin: wallet.publicKey,
      poolState: poolState.publicKey,
      rewardMint,
      vaultAuthority,
      rewardVault,
      rewardConfig,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    })
    .rpc();

  if (fundRaw > 0n) {
    await program.methods
      .fundRewardVault(new anchor.BN(fundRaw.toString()))
      .accounts({
        funder: wallet.publicKey,
        poolState: poolState.publicKey,
        rewardConfig,
        funderRewardTokenAccount: rewardAta,
        rewardVault,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }
  if (opts.rate > 0n) {
    // 充值不自动解除 RewardsExhausted；管理员必须显式 Resume。
    await program.methods
      .unpause()
      .accounts({ admin: wallet.publicKey, poolState: poolState.publicKey })
      .remainingAccounts([{ pubkey: rewardConfig, isWritable: true, isSigner: false }])
      .rpc();
  }
  if (!opts.noStake && stakeRaw > 0n) {
    await program.methods
      .initUserReward()
      .accounts({
        user: wallet.publicKey,
        poolState: poolState.publicKey,
        rewardConfig,
        userRewardEntry,
        systemProgram: SystemProgram.programId,
      })
      .rpc();
    await program.methods
      .stake(new anchor.BN(stakeRaw.toString()))
      .accounts({
        user: wallet.publicKey,
        poolState: poolState.publicKey,
        stakingMint,
        vaultAuthority,
        userStakingTokenAccount: stakingAta,
        stakingVault,
        userStake,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts([
        { pubkey: rewardConfig, isWritable: true, isSigner: false },
        { pubkey: userRewardEntry, isWritable: true, isSigner: false },
      ])
      .rpc();
  }

  const pool = await program.account.poolState.fetch(poolState.publicKey);
  const config = await program.account.rewardConfig.fetch(rewardConfig);
  const vault = await getAccount(connection, rewardVault);
  const stakeVaultAccount = await getAccount(connection, stakingVault);
  if (
    !pool.admin.equals(wallet.publicKey) ||
    !pool.stakingMint.equals(stakingMint) ||
    !pool.stakingVault.equals(stakingVault) ||
    pool.rewardCount !== 1 ||
    pool.paused ||
    pool.rewardsExhausted ||
    !config.pool.equals(poolState.publicKey) ||
    !config.rewardVault.equals(rewardVault) ||
    vault.amount < fundRaw ||
    vault.amount <
      BigInt(config.freeBudget.toString()) + BigInt(config.reservedUnclaimed.toString()) ||
    stakeVaultAccount.amount < (!opts.noStake ? stakeRaw : 0n)
  ) {
    throw new Error("建池后账户校验失败，请检查输出的地址与链上状态");
  }
  console.log("Pool State:", poolState.publicKey.toBase58());
  console.log("Staking Mint:", stakingMint.toBase58());
  console.log("Reward Mint:", rewardMint.toBase58());
  console.log("Staking Vault:", stakingVault.toBase58());
  console.log("Reward Vault:", rewardVault.toBase58());
  console.log("RewardConfig:", rewardConfig.toBase58());
  console.log("Vault Authority:", vaultAuthority.toBase58());
  console.log(
    "状态:",
    pool.paused ? "Paused" : pool.rewardsExhausted ? "RewardsExhausted" : "Active",
  );
  console.log("Free Budget:", config.freeBudget.toString());
  console.log("Reserved:", config.reservedUnclaimed.toString());
  console.log("Vault Balance:", vault.amount.toString());
}

main().catch((error) => {
  console.error("建池失败:", error);
  process.exitCode = 1;
});
