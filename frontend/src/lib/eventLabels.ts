import type { EventType } from "../types";

/** 通知与交易记录共用同一套用户可见事件名称。 */
export const EVENT_LABELS: Record<EventType, string> = {
  stake: "质押",
  unstake: "解除质押",
  claim: "领取奖励",
  emergencyWithdraw: "紧急退出",
  fundRewardVault: "充值奖励金库",
  rewardRateUpdated: "奖励速率已更新",
  poolPaused: "质押池已暂停",
  poolUnpaused: "质押池已恢复",
  adminTransferProposed: "管理员转移已提议",
  adminTransferred: "管理员已转移",
  poolClosed: "质押池已销户",
  poolClosing: "质押池关闭中",
  userRewardEntryClosed: "奖励条目已关闭",
  userStakeClosed: "仓位账户已关闭",
  rewardWithdrawn: "奖励预算已提取",
  poolInitialized: "质押池已创建",
  rewardAdded: "奖励已添加",
  rewardRemoved: "奖励已移除",
};
