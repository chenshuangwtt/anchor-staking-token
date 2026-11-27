import path from "node:path";
import type { Idl } from "@coral-xyz/anchor";

export const STAKING_PROGRAM_ID = "622xVyjYR8WRx4WcsoFhonE46PmVfcszreZ1nTA12Rnz";
export const WRITE_APPROVAL = "I_ACCEPT_PERSISTENT_8899_TEST_WRITES";

/** Program 的默认 coder 基于 camelCase 的 program.idl，而非 PascalCase 的 rawIdl。 */
export function readP2BAccountSizes(coder: { size(accountName: string): number }) {
  return {
    PoolState: coder.size("poolState"),
    RewardConfig: coder.size("rewardConfig"),
    UserStake: coder.size("userStake"),
    UserRewardEntry: coder.size("userRewardEntry"),
  };
}

type TestEnvironment = {
  P2_TEST_WRITE_APPROVAL?: string;
  ANCHOR_PROVIDER_URL?: string;
  ANCHOR_WALLET?: string;
  P2_TEST_WALLET_PUBKEY?: string;
};

/** 所有检查必须在第一次空投、建池或转账前完成。 */
export function assertIntegrationPermission(
  env: TestEnvironment,
  actualRpc: string,
  actualWalletPubkey: string,
): void {
  if (env.P2_TEST_WRITE_APPROVAL !== WRITE_APPROVAL) {
    throw new Error("拒绝持久化 8899 写入测试：缺少显式 P2_TEST_WRITE_APPROVAL");
  }
  if (!env.ANCHOR_PROVIDER_URL) throw new Error("必须显式设置 ANCHOR_PROVIDER_URL");

  let configured: URL;
  let actual: URL;
  try {
    configured = new URL(env.ANCHOR_PROVIDER_URL);
    actual = new URL(actualRpc);
  } catch {
    throw new Error("测试 RPC URL 无效");
  }
  const valid = (url: URL) =>
    url.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(url.hostname) &&
    url.port === "8899" &&
    !url.username &&
    !url.password &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash;
  if (!valid(configured) || !valid(actual) || configured.toString() !== actual.toString()) {
    throw new Error("集成测试仅允许显式指定并实际连接同一个本机 8899 RPC");
  }
  if (
    !env.ANCHOR_WALLET ||
    !(path.posix.isAbsolute(env.ANCHOR_WALLET) || path.win32.isAbsolute(env.ANCHOR_WALLET))
  ) {
    throw new Error("必须显式指定绝对路径 ANCHOR_WALLET");
  }
  if (!env.P2_TEST_WALLET_PUBKEY || env.P2_TEST_WALLET_PUBKEY !== actualWalletPubkey) {
    throw new Error("测试钱包公钥与 P2_TEST_WALLET_PUBKEY 不一致");
  }
}

/** 校验 Anchor 加载的真实生成 IDL，而非前端 Mock 夹具。 */
export function assertP2BIdl(
  rawIdl: Idl,
  programId: string,
  sizes: Record<"PoolState" | "RewardConfig" | "UserStake" | "UserRewardEntry", number>,
): void {
  if (programId !== STAKING_PROGRAM_ID || rawIdl.address !== STAKING_PROGRAM_ID) {
    throw new Error("Program ID 与 P2-B IDL/项目配置不一致");
  }
  for (const [name, expected] of Object.entries({
    PoolState: 193,
    RewardConfig: 225,
    UserStake: 125,
    UserRewardEntry: 105,
  })) {
    if (sizes[name as keyof typeof sizes] !== expected) {
      throw new Error(
        `${name} IDL 账户长度不符：预期 ${expected}，实际 ${sizes[name as keyof typeof sizes]}`,
      );
    }
  }
  const poolFields = rawIdl.types?.find((item) => item.name === "PoolState")?.type;
  if (!poolFields || poolFields.kind !== "struct" || !Array.isArray(poolFields.fields)) {
    throw new Error("P2-B IDL 缺少 PoolState 字段定义");
  }
  for (const [name, type] of [
    ["closing", "bool"],
    ["open_user_stakes", "u32"],
    ["open_reward_entries", "u32"],
  ]) {
    if (
      !poolFields.fields.some(
        (field) =>
          typeof field === "object" &&
          field !== null &&
          "name" in field &&
          field.name === name &&
          field.type === type,
      )
    ) {
      throw new Error(`P2-B IDL 缺少 PoolState.${name}: ${type}`);
    }
  }
  const writable: Record<string, string[]> = {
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
  for (const [name, accounts] of Object.entries(writable)) {
    const instruction = rawIdl.instructions.find((item) => item.name === name);
    if (!instruction) throw new Error(`P2-B IDL 缺少指令 ${name}`);
    for (const accountName of accounts) {
      const account = instruction.accounts.find((item) => item.name === accountName);
      if (!account || !("writable" in account) || !account.writable) {
        throw new Error(`P2-B IDL 的 ${name}.${accountName} 缺少 writable 权限`);
      }
    }
  }
  for (const eventName of ["RewardSurplusRecoveredEvent", "StakingSurplusRecoveredEvent"]) {
    if (!rawIdl.events?.some((event) => event.name === eventName)) {
      throw new Error(`P2-B IDL 缺少事件 ${eventName}`);
    }
  }
}
