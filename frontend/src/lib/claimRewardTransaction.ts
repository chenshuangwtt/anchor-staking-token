import type { Idl, Program } from "@coral-xyz/anchor";
import type { Connection, AccountMeta, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { SystemProgram } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import type { RewardConfigInfo } from "../types";
import { findRewardConfig, findUserReward, findUserStake, findVaultAuthority } from "./pda";

/** 缺失的奖励条目与 Claim 放在同一笔交易，避免初始化成功而领取失败的半完成状态。 */
export async function submitClaimReward({
  program,
  connection,
  poolPubkey,
  user,
  rewardConfig,
  remainingAccounts,
}: {
  program: Program<Idl>;
  connection: Connection;
  poolPubkey: PublicKey;
  user: PublicKey;
  rewardConfig: RewardConfigInfo;
  remainingAccounts: AccountMeta[];
}): Promise<string> {
  const [expectedConfig] = findRewardConfig(poolPubkey, rewardConfig.rewardMint);
  if (!rewardConfig.pool.equals(poolPubkey) || !rewardConfig.pubkey.equals(expectedConfig)) {
    throw new Error("奖励配置 PDA 与池子或 Mint 不匹配");
  }

  const [vaultAuthority] = findVaultAuthority(poolPubkey);
  const [userStake] = findUserStake(poolPubkey, user);
  const [userRewardEntry] = findUserReward(user, rewardConfig.pubkey);
  const userRewardAta = getAssociatedTokenAddressSync(rewardConfig.rewardMint, user);
  const preInstructions: TransactionInstruction[] = [];

  if (!await connection.getAccountInfo(userRewardEntry)) {
    // init_if_needed 对并发初始化安全；失败时整笔交易回滚，不单独提交账户创建。
    preInstructions.push(await program.methods.initUserReward().accounts({
      user,
      poolState: poolPubkey,
      rewardConfig: rewardConfig.pubkey,
      userRewardEntry,
      systemProgram: SystemProgram.programId,
    }).remainingAccounts([{ pubkey: userStake, isWritable: false, isSigner: false }]).instruction());
  }

  if (!await connection.getAccountInfo(userRewardAta)) {
    preInstructions.push(createAssociatedTokenAccountIdempotentInstruction(
      user,
      userRewardAta,
      user,
      rewardConfig.rewardMint,
    ));
  }

  return program.methods.claimReward().accounts({
    user,
    poolState: poolPubkey,
    rewardMint: rewardConfig.rewardMint,
    vaultAuthority,
    userStake,
    rewardConfig: rewardConfig.pubkey,
    userRewardEntry,
    rewardVault: rewardConfig.rewardVault,
    userRewardTokenAccount: userRewardAta,
    tokenProgram: TOKEN_PROGRAM_ID,
  }).remainingAccounts(remainingAccounts).preInstructions(preInstructions).rpc();
}
