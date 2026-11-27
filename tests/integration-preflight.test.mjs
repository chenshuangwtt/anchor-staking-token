import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Program } from "@coral-xyz/anchor";
import {
  assertIntegrationPermission,
  assertP2BIdl,
  readP2BAccountSizes,
  STAKING_PROGRAM_ID,
  WRITE_APPROVAL,
} from "./integration-preflight.ts";

test("可用 IDL 的 coder 仅接受 camelCase 账户名，并计算真实长度", () => {
  const generatedIdl = new URL("../target/idl/anchor_staking_token.json", import.meta.url);
  // CI 不构建 Anchor；本地优先使用生成 IDL，缺失时使用仓库已提交的前端副本。
  const idlPath = existsSync(generatedIdl)
    ? generatedIdl
    : new URL("../frontend/src/lib/idl.json", import.meta.url);
  const rawIdl = JSON.parse(readFileSync(idlPath, "utf8"));
  const program = new Program(rawIdl, {});
  const names = ["PoolState", "RewardConfig", "UserStake", "UserRewardEntry"];
  for (const name of names) {
    assert.ok(program.rawIdl.accounts.some((account) => account.name === name));
    assert.throws(() => program.coder.accounts.size(name), /Account not found/);
  }
  assert.deepEqual(readP2BAccountSizes(program.coder.accounts), {
    PoolState: 193,
    RewardConfig: 225,
    UserStake: 125,
    UserRewardEntry: 105,
  });
  for (const name of ["RewardSurplusRecoveredEvent", "StakingSurplusRecoveredEvent"]) {
    assert.ok(program.rawIdl.events.some((event) => event.name === name));
    assert.ok(
      program.idl.events.some((event) => event.name === name[0].toLowerCase() + name.slice(1)),
    );
  }
  assert.doesNotThrow(() =>
    assertP2BIdl(
      program.rawIdl,
      program.programId.toBase58(),
      readP2BAccountSizes(program.coder.accounts),
    ),
  );
});

const rpc = "http://127.0.0.1:8899/";
const wallet = STAKING_PROGRAM_ID;
const env = () => ({
  P2_TEST_WRITE_APPROVAL: WRITE_APPROVAL,
  ANCHOR_PROVIDER_URL: rpc,
  ANCHOR_WALLET: "/root/solana_project/test-only-wallet.json",
  P2_TEST_WALLET_PUBKEY: wallet,
});

test("默认拒绝持久化 8899 写入，授权后仅允许精确本机地址", () => {
  assert.throws(() => assertIntegrationPermission({}, rpc, wallet), /显式/);
  assert.doesNotThrow(() => assertIntegrationPermission(env(), rpc, wallet));
  assert.doesNotThrow(() =>
    assertIntegrationPermission(
      { ...env(), ANCHOR_PROVIDER_URL: "http://localhost:8899" },
      "http://localhost:8899/",
      wallet,
    ),
  );
  for (const endpoint of [
    "http://127.0.0.1:9900",
    "https://api.devnet.solana.com",
    "http://192.168.1.2:8899",
    "http://127.0.0.1:8899/other",
  ]) {
    assert.throws(
      () =>
        assertIntegrationPermission({ ...env(), ANCHOR_PROVIDER_URL: endpoint }, endpoint, wallet),
      /8899/,
    );
  }
  assert.throws(
    () => assertIntegrationPermission(env(), "http://localhost:8899", wallet),
    /同一个/,
  );
});

test("测试钱包和显式路径必须与实际 provider 匹配", () => {
  assert.throws(
    () => assertIntegrationPermission({ ...env(), ANCHOR_WALLET: "wallet.json" }, rpc, wallet),
    /绝对路径/,
  );
  assert.throws(
    () => assertIntegrationPermission({ ...env(), P2_TEST_WALLET_PUBKEY: "wrong" }, rpc, wallet),
    /公钥/,
  );
});

const writable = {
  begin_close: ["pool_state"],
  close_pool: ["pool_state", "staking_vault", "admin_staking_token_account"],
  close_user_reward_entry: ["pool_state", "user_reward_entry"],
  close_user_stake: ["pool_state", "user_stake"],
  remove_reward: ["pool_state", "reward_config", "reward_vault", "admin_reward_token_account"],
  fund_reward_vault: ["pool_state", "reward_config", "reward_vault"],
  claim_reward: ["pool_state", "reward_config", "user_reward_entry", "reward_vault"],
  stake: ["pool_state", "user_stake", "staking_vault"],
  unstake: ["pool_state", "user_stake", "staking_vault"],
};
const sizes = { PoolState: 193, RewardConfig: 225, UserStake: 125, UserRewardEntry: 105 };
const idl = () => ({
  address: STAKING_PROGRAM_ID,
  events: ["RewardSurplusRecoveredEvent", "StakingSurplusRecoveredEvent"].map((name) => ({ name })),
  types: [
    {
      name: "PoolState",
      type: {
        kind: "struct",
        fields: [
          { name: "closing", type: "bool" },
          { name: "open_user_stakes", type: "u32" },
          { name: "open_reward_entries", type: "u32" },
        ],
      },
    },
  ],
  instructions: Object.entries(writable).map(([name, accounts]) => ({
    name,
    accounts: accounts.map((account) => ({ name: account, writable: true })),
  })),
});

test("完整 P2-B IDL、Program ID 与账户长度可通过预检", () => {
  assert.doesNotThrow(() => assertP2BIdl(idl(), STAKING_PROGRAM_ID, sizes));
  assert.throws(() => assertP2BIdl(idl(), "wrong", sizes), /Program ID/);
  assert.throws(() => assertP2BIdl(idl(), STAKING_PROGRAM_ID, { ...sizes, PoolState: 184 }), /193/);
});

test("缺少指令、字段或可写账户时在写链前拒绝", () => {
  const missingInstruction = idl();
  missingInstruction.instructions = missingInstruction.instructions.filter(
    (item) => item.name !== "begin_close",
  );
  assert.throws(() => assertP2BIdl(missingInstruction, STAKING_PROGRAM_ID, sizes), /begin_close/);
  const missingField = idl();
  missingField.types[0].type.fields.pop();
  assert.throws(() => assertP2BIdl(missingField, STAKING_PROGRAM_ID, sizes), /open_reward_entries/);
  const readonly = idl();
  readonly.instructions
    .find((item) => item.name === "remove_reward")
    .accounts.find((item) => item.name === "reward_vault").writable = false;
  assert.throws(
    () => assertP2BIdl(readonly, STAKING_PROGRAM_ID, sizes),
    /remove_reward.reward_vault/,
  );
  const missingEvent = idl();
  missingEvent.events.pop();
  assert.throws(
    () => assertP2BIdl(missingEvent, STAKING_PROGRAM_ID, sizes),
    /StakingSurplusRecoveredEvent/,
  );
});
