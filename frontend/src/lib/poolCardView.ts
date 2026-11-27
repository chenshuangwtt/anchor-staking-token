import type { PoolInfo, RewardConfigInfo } from "../types";
import { computeApr } from "./format.ts";
import { formatRawTokenAmount } from "./rewardMath.ts";
import type { PoolStatus } from "./poolStatus";

export function displayTokenAmount(raw: { toString(): string }, decimals: number): string {
  return formatRawTokenAmount(BigInt(raw.toString()), decimals);
}

export function displayVaultBalance(raw: number, decimals: number): string {
  return Number.isSafeInteger(raw) && raw >= 0
    ? formatRawTokenAmount(BigInt(raw), decimals)
    : "N/A";
}

/** 每种奖励独立估算；停发状态不展示可能误导用户的年化数字。 */
export function displayRewardApr(
  pool: PoolInfo,
  reward: RewardConfigInfo,
  status: PoolStatus,
  prices?: Map<string, number | null>,
): string {
  if (status !== "Active") return "N/A";
  return computeApr(reward.rewardRatePerSecond, pool.totalStaked, reward.decimals, {
    rewardPrice: prices?.get(reward.rewardMint.toBase58()) ?? null,
    stakingPrice: prices?.get(pool.stakingMint.toBase58()) ?? null,
    stakingDecimals: pool.stakingDecimals,
    sameMint: reward.rewardMint.equals(pool.stakingMint),
  });
}
