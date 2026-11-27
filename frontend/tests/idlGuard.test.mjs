import test from "node:test";
import assert from "node:assert/strict";
import { assertRewardConfigWritable, assertSurplusCloseAccount } from "../src/lib/idlGuard.ts";

test("旧 IDL 的只读 RewardConfig 在发送 Fund 前被拒绝", () => {
  const idl = {
    instructions: [{ name: "fund_reward_vault", accounts: [{ name: "reward_config" }] }],
  };
  assert.throws(() => assertRewardConfigWritable(idl, "fund_reward_vault"), /writable/);
});

test("缺少指令或账户时不默认为可写", () => {
  const idl = { instructions: [] };
  assert.throws(() => assertRewardConfigWritable(idl, "withdraw_reward"), /writable/);
});

test("真实 IDL 标记可写时允许 Fund 与管理员提取", () => {
  const idl = {
    instructions: ["fund_reward_vault", "withdraw_reward"].map((name) => ({
      name,
      accounts: [{ name: "reward_config", writable: true }],
    })),
  };
  assert.doesNotThrow(() => assertRewardConfigWritable(idl, "fund_reward_vault"));
  assert.doesNotThrow(() => assertRewardConfigWritable(idl, "withdraw_reward"));
});

test("Surplus 清算必须使用新版 IDL 的可写管理员收款账户", () => {
  const idl = {
    instructions: [
      { name: "remove_reward", accounts: [{ name: "admin_reward_token_account", writable: true }] },
      { name: "close_pool", accounts: [{ name: "admin_staking_token_account", writable: true }] },
    ],
  };
  assert.doesNotThrow(() =>
    assertSurplusCloseAccount(idl, "remove_reward", "admin_reward_token_account"),
  );
  assert.doesNotThrow(() =>
    assertSurplusCloseAccount(idl, "close_pool", "admin_staking_token_account"),
  );
  assert.throws(
    () =>
      assertSurplusCloseAccount(
        { instructions: [{ name: "remove_reward", accounts: [] }] },
        "remove_reward",
        "admin_reward_token_account",
      ),
    /缺少/,
  );
  assert.throws(
    () =>
      assertSurplusCloseAccount(
        {
          instructions: [
            {
              name: "close_pool",
              accounts: [{ name: "admin_staking_token_account", writable: false }],
            },
          ],
        },
        "close_pool",
        "admin_staking_token_account",
      ),
    /可写账户/,
  );
});
