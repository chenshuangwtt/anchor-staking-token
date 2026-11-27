import test from "node:test";
import assert from "node:assert/strict";
import BN from "bn.js";
import { getPoolStatus } from "../src/lib/poolStatus.ts";

function pool(rate = 2, budget = 10, shares = 100) {
  return {
    paused: false,
    rewardsExhausted: false,
    closing: false,
    totalBoostedShares: new BN(shares),
    rewards: [{
      rewardRatePerSecond: new BN(rate),
      freeBudget: new BN(budget),
      lastRewardTime: new BN(100),
    }],
  };
}

test("预算耗尽按最后一个有覆盖的秒计算，链上尚未结算时标记预测", () => {
  const value = pool(2, 9);
  assert.deepEqual(getPoolStatus(value, 104), { status: "Active", projected: false });
  assert.deepEqual(getPoolStatus(value, 105), { status: "Rewards Exhausted", projected: true });
  value.rewardsExhausted = true;
  assert.deepEqual(getPoolStatus(value, 105), { status: "Rewards Exhausted", projected: false });
});

test("暂停与耗尽是独立状态；补款不会自动恢复", () => {
  const value = pool(2, 0);
  value.paused = true;
  value.rewardsExhausted = true;
  assert.deepEqual(getPoolStatus(value, 500), { status: "Paused", projected: false });
  value.paused = false;
  value.rewards[0].freeBudget = new BN(20);
  assert.deepEqual(getPoolStatus(value, 500), { status: "Rewards Exhausted", projected: false });
});

test("零份额不消费未来预算，零释放配置不导致全池停发", () => {
  const value = pool(2, 10, 0);
  assert.deepEqual(getPoolStatus(value, 1000), { status: "Active", projected: false });
  value.rewards[0].rewardRatePerSecond = new BN(0);
  value.rewards[0].freeBudget = new BN(0);
  value.totalBoostedShares = new BN(100);
  assert.deepEqual(getPoolStatus(value, 1000), { status: "Active", projected: false });
});

test("任一启用的奖励先耗尽，全池状态停发", () => {
  const value = pool(1, 100);
  value.rewards.push({
    rewardRatePerSecond: new BN(10),
    freeBudget: new BN(15),
    lastRewardTime: new BN(100),
  });
  assert.deepEqual(getPoolStatus(value, 102), { status: "Rewards Exhausted", projected: true });
});

test("Closing 优先于 Paused 与 Rewards Exhausted，永不预测恢复", () => {
  const value = pool(10, 0);
  value.closing = true;
  value.paused = true;
  value.rewardsExhausted = true;
  assert.deepEqual(getPoolStatus(value, 1000), { status: "Closing", projected: false });
});
