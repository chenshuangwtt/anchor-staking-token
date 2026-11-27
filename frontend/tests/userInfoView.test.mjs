import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsImport } from "tsx/esm/api";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

const { default: UserInfo } = await tsImport("../src/components/UserInfo.tsx", import.meta.url);
const key = (byte) => new PublicKey(new Uint8Array(32).fill(byte));
const reward = (byte, rate = 1) => ({
  pubkey: key(byte + 10), rewardMint: key(byte), rewardRatePerSecond: new BN(rate), decimals: 6,
});
const rewards = [reward(3), reward(4), reward(5, 0)];
const userStake = {
  amount: new BN(1_000_000), lastStakeTime: new BN(0), initialStakeTime: new BN(0),
  unlockTime: new BN(0), boostBps: 10_000, boostedShares: new BN(100), stakeAccountExists: true,
  entries: [
    { rewardConfig: rewards[0].pubkey, pendingReward: new BN(1000), exists: true },
    { rewardConfig: rewards[1].pubkey, pendingReward: new BN(2500), exists: true },
    { rewardConfig: rewards[2].pubkey, pendingReward: new BN(0), exists: false },
  ],
};

function render(emissionStopped = false) {
  return renderToStaticMarkup(React.createElement(UserInfo, {
    userStake, rewards, emissionStopped, minStakeDuration: 0,
    totalBoostedShares: new BN(100), stakingDecimals: 6,
  }));
}

test("多奖励仓位一张表对应三个 Mint，已结算与预计值独立且可复制", () => {
  const html = render();
  assert.equal((html.match(/<tr/g) ?? []).length, 4);
  assert.equal((html.match(/已结算待领取/g) ?? []).length, 2);
  assert.match(html, /预计每小时/);
  assert.match(html, /预计每天/);
  assert.match(html, /不保证支付/);
  assert.match(html, /0\.001/);
  assert.match(html, /0\.0025/);
  assert.match(html, /0\.0036/);
  assert.match(html, /0\.0864/);
  for (const item of rewards) assert.ok(html.includes(`复制地址 ${item.rewardMint.toBase58()}`));
  assert.ok(!html.includes("Pending"));
  assert.ok(!html.includes("Estimated"));
});

test("停发时不显示新增收益，未初始化条目不伪装为零待领取", () => {
  const html = render(true);
  assert.match(html, /当前停发/);
  assert.match(html, /0\.001/);
  assert.match(html, /0\.0025/);
  assert.ok(!html.includes("0.0036"));
  assert.match(html, /—/);
});
