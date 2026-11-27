import test from "node:test";
import assert from "node:assert/strict";
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import { displayRewardApr, displayTokenAmount, displayVaultBalance } from "../src/lib/poolCardView.ts";
import { isAdminRoute, isPoolsRoute } from "../src/lib/navigation.ts";

const key = (byte) => new PublicKey(new Uint8Array(32).fill(byte));

test("Pools 与详情归属同一导航，Admin 独立高亮", () => {
  assert.equal(isPoolsRoute("/"), true);
  assert.equal(isPoolsRoute("/pool/abc"), true);
  assert.equal(isPoolsRoute("/admin"), false);
  assert.equal(isAdminRoute("/admin"), true);
  assert.equal(isAdminRoute("/pool/abc"), false);
});

test("单奖励与多奖励独立展示 APR，价格缺失时不伪造跨 Mint 收益", () => {
  const stakeMint = key(1);
  const rewardA = { rewardMint: stakeMint, rewardRatePerSecond: new BN(1), decimals: 6 };
  const rewardB = { rewardMint: key(2), rewardRatePerSecond: new BN(2), decimals: 9 };
  const pool = {
    stakingMint: stakeMint,
    stakingDecimals: 6,
    totalStaked: new BN(10_000),
    rewards: [rewardA, rewardB],
  };
  assert.equal(displayRewardApr(pool, rewardA, "Active"), "315,360%");
  assert.equal(displayRewardApr(pool, rewardB, "Active"), "N/A");
  const prices = new Map([[stakeMint.toBase58(), 1], [rewardB.rewardMint.toBase58(), 2]]);
  assert.equal(displayRewardApr(pool, rewardB, "Active", prices), "1,261.44%");
  for (const status of ["Paused", "Rewards Exhausted", "Closing"]) {
    assert.equal(displayRewardApr(pool, rewardA, status, prices), "N/A");
  }
});

test("账本原始金额不经过浮点转换，超出安全整数的 Vault 不伪称精确", () => {
  assert.equal(displayTokenAmount(new BN("9007199254740993"), 6), "9007199254.740993");
  assert.equal(displayVaultBalance(1_000_000, 6), "1");
  assert.equal(displayVaultBalance(Number.MAX_SAFE_INTEGER + 1, 6), "N/A");
});
