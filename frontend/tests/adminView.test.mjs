import test from "node:test";
import assert from "node:assert/strict";
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import { adminRole, canResumePool, cannotRemoveReward, closeBlockers, parseProposedAdmin } from "../src/lib/adminView.ts";
import { parseRawU64 } from "../src/lib/transactionInputs.ts";

const key = (byte) => new PublicKey(new Uint8Array(32).fill(byte));
const reward = (rate, free, reserved = 0, vaultBalance = 0) => ({
  rewardRatePerSecond: new BN(rate),
  freeBudget: new BN(free),
  reservedUnclaimed: new BN(reserved),
  vaultBalance,
});
const pool = () => ({
  admin: key(1),
  pendingAdmin: key(2),
  totalStaked: new BN(0),
  totalBoostedShares: new BN(0),
  openUserStakes: 0,
  openRewardEntries: 0,
  rewardCount: 0,
  rewards: [],
  closing: false,
});

test("池子权限随选中 Pool 与钱包变化，不复用旧池管理员身份", () => {
  const first = pool();
  const second = { ...pool(), admin: key(3), pendingAdmin: PublicKey.default };
  assert.equal(adminRole(first, key(1)), "admin");
  assert.equal(adminRole(first, key(2)), "pending");
  assert.equal(adminRole(second, key(1)), "viewer");
  assert.equal(adminRole(second, key(3)), "admin");
  assert.equal(adminRole(first, null), "viewer");
});

test("新管理员地址拒绝无效、默认地址和当前管理员", () => {
  assert.equal(parseProposedAdmin(key(2).toBase58(), key(1)).toBase58(), key(2).toBase58());
  assert.throws(() => parseProposedAdmin("not-a-key", key(1)));
  assert.throws(() => parseProposedAdmin(PublicKey.default.toBase58(), key(1)));
  assert.throws(() => parseProposedAdmin(key(1).toBase58(), key(1)));
});

test("多奖励预算独立决定 Resume，原始费率 0 保持合法", () => {
  const current = pool();
  current.rewards = [reward(0, 0), reward(1, 10)];
  assert.equal(canResumePool(current), true);
  current.rewards.push(reward(100, 0));
  assert.equal(canResumePool(current), false);
  assert.equal(parseRawU64("0"), "0");
});

test("清算阻碍动态更新，奖励移除仍受账户、预算、债务和金库限制", () => {
  const current = pool();
  current.totalStaked = new BN(1);
  current.totalBoostedShares = new BN(2);
  current.openUserStakes = 1;
  current.openRewardEntries = 2;
  current.rewardCount = 1;
  assert.equal(closeBlockers(current).length, 5);
  const config = reward(0, 0, 0, 5);
  assert.equal(cannotRemoveReward(current, config), true);
  current.totalStaked = new BN(0);
  current.totalBoostedShares = new BN(0);
  current.openUserStakes = 0;
  current.openRewardEntries = 0;
  current.rewardCount = 0;
  current.closing = true;
  assert.deepEqual(closeBlockers(current), []);
  assert.equal(cannotRemoveReward(current, config), false);
  config.reservedUnclaimed = new BN(1);
  assert.equal(cannotRemoveReward(current, config), true);
});
