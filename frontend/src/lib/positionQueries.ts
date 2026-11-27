import type { Program } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import BN from "bn.js";
import type { AnchorStakingToken } from "./idl-types";
import { findUserReward, findUserStake } from "./pda";
import { accountField, type TokenReader } from "./poolQueries";
import type { PoolInfo, UserInfo, UserRewardEntryInfo } from "../types";

export async function fetchUserPosition(
  program: Program<AnchorStakingToken>,
  reader: TokenReader,
  pool: PoolInfo,
  wallet: PublicKey,
): Promise<{ userStake: UserInfo | null; userStakingTokenBalance: number }> {
  const [stakePda] = findUserStake(pool.pubkey, wallet);
  const stakingAta = getAssociatedTokenAddressSync(pool.stakingMint, wallet);
  const [stake, walletBalance] = await Promise.all([
    (program.account as any).userStake.fetchNullable(stakePda),
    reader.balance(stakingAta),
  ]);
  if (stake && ((stake.boostedShares ?? stake.boosted_shares) == null ||
      (stake.unlockTime ?? stake.unlock_time) == null)) {
    throw new Error("前端 IDL 缺少 P1 UserStake 字段，请同步真实 IDL");
  }
  const entries: UserRewardEntryInfo[] = await Promise.all(
    pool.rewards.map(async (reward) => {
      const [pubkey] = findUserReward(wallet, reward.pubkey);
      const entry = await (program.account as any).userRewardEntry.fetchNullable(pubkey);
      if (entry && (entry.rewardFraction ?? entry.reward_fraction) == null) {
        throw new Error("前端 IDL 缺少 P1 UserRewardEntry 字段，请同步真实 IDL");
      }
      return {
        pubkey,
        exists: Boolean(entry),
        user: wallet,
        rewardConfig: reward.pubkey,
        rewardDebt: entry ? accountField(entry, "rewardDebt", "reward_debt") : new BN(0),
        pendingReward: entry ? accountField(entry, "pendingReward", "pending_reward") : new BN(0),
      };
    }),
  );
  if (!stake && !entries.some((entry) => entry.exists)) {
    return { userStake: null, userStakingTokenBalance: walletBalance ?? 0 };
  }
  return {
    userStake: {
      stakeAccountExists: Boolean(stake),
      user: stake?.user ?? wallet,
      amount: stake?.amount ?? new BN(0),
      lastStakeTime: stake ? accountField(stake, "lastStakeTime", "last_stake_time") : new BN(0),
      initialStakeTime: stake ? accountField(stake, "initialStakeTime", "initial_stake_time") : new BN(0),
      lockDuration: stake ? accountField(stake, "lockDuration", "lock_duration") : new BN(0),
      unlockTime: stake ? accountField(stake, "unlockTime", "unlock_time") : new BN(0),
      boostBps: stake ? accountField(stake, "boostBps", "boost_bps") : 10_000,
      boostedShares: stake ? accountField(stake, "boostedShares", "boosted_shares") : new BN(0),
      bump: stake?.bump ?? 0,
      entries,
    },
    userStakingTokenBalance: walletBalance ?? 0,
  };
}
