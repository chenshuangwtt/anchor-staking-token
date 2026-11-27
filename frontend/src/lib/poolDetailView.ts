import type { PoolStatus } from "./poolStatus";

/** 停发状态只影响新增奖励，不能把领取与本金退出描述成不可用。 */
export function poolStatusNote(status: PoolStatus, projected = false): string | null {
  switch (status) {
    case "Active":
      return null;
    case "Paused":
      return "池子已暂停新增奖励；已获得的奖励仍可领取，本金仍可按规则退出。";
    case "Rewards Exhausted":
      return projected
        ? "按当前时间推算奖励预算已耗尽，待链上结算；历史奖励与本金仍可领取或退出。"
        : "奖励预算已耗尽；停止产生新增奖励，历史奖励与本金仍可领取或退出。";
    case "Closing":
      return "池子已永久停发；可退出本金、领取历史奖励并清理用户账户。";
  }
}
