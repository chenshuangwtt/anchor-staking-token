import type { PoolInfo } from "../types";

export type PoolStatus = "Active" | "Rewards Exhausted" | "Paused" | "Closing";

export const POOL_STATUS_LABEL: Record<PoolStatus, string> = {
  Active: "运行中",
  Paused: "已暂停",
  "Rewards Exhausted": "奖励耗尽",
  Closing: "关闭中",
};

/** Admin 摘要只报告 PoolState 已落链状态，不用未读取的奖励预算伪造预测。 */
export function getRecordedPoolStatus(pool: Pick<PoolInfo, "closing" | "paused" | "rewardsExhausted">): PoolStatus {
  if (pool.closing) return "Closing";
  if (pool.paused) return "Paused";
  if (pool.rewardsExhausted) return "Rewards Exhausted";
  return "Active";
}

/** 链上状态优先；尚无交易落链时，用预算与时间预测已经发生的耗尽。 */
export function getPoolStatus(pool: PoolInfo, now = Math.floor(Date.now() / 1000)) {
  if (pool.closing) return { status: "Closing" as PoolStatus, projected: false };
  if (pool.paused) return { status: "Paused" as PoolStatus, projected: false };
  if (pool.rewardsExhausted) {
    return { status: "Rewards Exhausted" as PoolStatus, projected: false };
  }
  const nowSeconds = BigInt(now);
  for (const reward of pool.rewards) {
    const rate = BigInt(reward.rewardRatePerSecond.toString());
    if (rate === 0n) continue;
    const free = BigInt(reward.freeBudget.toString());
    if (free === 0n) return { status: "Rewards Exhausted" as PoolStatus, projected: true };
    if (pool.totalBoostedShares.isZero()) continue;
    const last = BigInt(reward.lastRewardTime.toString());
    if (nowSeconds >= last + (free + rate - 1n) / rate) {
      return { status: "Rewards Exhausted" as PoolStatus, projected: true };
    }
  }
  return { status: "Active" as PoolStatus, projected: false };
}
