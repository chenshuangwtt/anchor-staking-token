import { PublicKey } from "@solana/web3.js";
import type { PoolInfo, RewardConfigInfo } from "../types";

export type AdminRole = "admin" | "pending" | "viewer";

export function adminRole(pool: PoolInfo | null, wallet: PublicKey | null): AdminRole {
  if (!pool || !wallet) return "viewer";
  if (pool.admin.equals(wallet)) return "admin";
  if (!pool.pendingAdmin.equals(PublicKey.default) && pool.pendingAdmin.equals(wallet)) {
    return "pending";
  }
  return "viewer";
}

export function parseProposedAdmin(input: string, currentAdmin: PublicKey): PublicKey {
  const next = new PublicKey(input.trim());
  if (next.equals(PublicKey.default) || next.equals(currentAdmin)) {
    throw new Error("新管理员必须是不同的有效钱包地址");
  }
  return next;
}

/** 这里只呈现管理列表中已有的基础条件；金库余额与债务仍由链上最终复核。 */
export function closeBlockers(pool: PoolInfo): string[] {
  return [
    ...(!pool.totalStaked.isZero() ? ["仍有质押本金"] : []),
    ...(!pool.totalBoostedShares.isZero() ? ["仍有有效份额"] : []),
    ...(pool.openUserStakes > 0 ? [`仍有 ${pool.openUserStakes} 个用户仓位账户`] : []),
    ...(pool.openRewardEntries > 0 ? [`仍有 ${pool.openRewardEntries} 个用户奖励账户`] : []),
    ...(pool.rewardCount > 0 ? [`仍有 ${pool.rewardCount} 个奖励配置未清算`] : []),
  ];
}

export function canResumePool(pool: PoolInfo): boolean {
  return pool.rewards.every((reward) =>
    reward.rewardRatePerSecond.isZero() || !reward.freeBudget.isZero(),
  );
}

export function cannotRemoveReward(pool: PoolInfo, reward: RewardConfigInfo): boolean {
  return pool.openRewardEntries > 0
    || !reward.freeBudget.isZero()
    || !reward.reservedUnclaimed.isZero()
    || (reward.vaultBalance !== 0 && (
      !pool.closing || !pool.totalStaked.isZero() || !pool.totalBoostedShares.isZero() || pool.openUserStakes > 0
    ));
}
