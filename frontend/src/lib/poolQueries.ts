import type { Program } from "@coral-xyz/anchor";
import { PublicKey, type Connection } from "@solana/web3.js";
import { getAccount, getMint, unpackAccount, TokenAccountNotFoundError } from "@solana/spl-token";
import type { AnchorStakingToken } from "./idl-types";
import type { PoolInfo, RewardConfigInfo } from "../types";
import { cachedPoolCreationSlot, sortPoolsByCreation } from "./poolCreationOrder.ts";
import { getRecordedPoolStatus } from "./poolStatus.ts";

type StakingProgram = Program<AnchorStakingToken>;
type DecodedAccount = { publicKey: PublicKey; account: any };

/** Anchor coder 返回的字段名取决于真实 IDL，读取时兼容 snake_case 与 camelCase。 */
export function accountField(account: any, camel: string, snake: string): any {
  const value = account?.[camel] ?? account?.[snake];
  if (value == null) throw new Error(`账户解码缺少字段 ${snake}`);
  return value;
}

// P1 RewardConfig::LEN + 8；旧版长度仅用于识别，不按旧布局解码或展示。
const CURRENT_REWARD_CONFIG_SIZE = 225;
const LEGACY_REWARD_CONFIG_SIZE = 137;
// P2-B 在 P2-A 数据后新增 bool + u32 + u32。旧账户只能识别，不能用新布局读取。
const CURRENT_POOL_STATE_SIZE = 193;
const LEGACY_POOL_STATE_SIZES = [175, 184];

export class UnsupportedPoolError extends Error {
  constructor(pool: PublicKey) {
    super(`旧版池子 ${pool.toBase58()} 的账户布局与当前 P2-B 不兼容，无法打开详情`);
    this.name = "UnsupportedPoolError";
  }
}

export interface PoolsSnapshot {
  pools: PoolInfo[];
  unsupportedPools: PublicKey[];
  unavailablePools: { pool: PublicKey; reason: string }[];
}

export interface TokenReader {
  mintDecimals(mint: PublicKey): Promise<number>;
  balance(account: PublicKey): Promise<number | null>;
  balances?(accounts: PublicKey[]): Promise<Map<string, number | null>>;
}

const tokenReaders = new WeakMap<Connection, TokenReader>();

export function rpcTokenReader(connection: Connection): TokenReader {
  const existing = tokenReaders.get(connection);
  if (existing) return existing;
  const mintDecimals = new Map<string, Promise<number>>();
  const reader: TokenReader = {
    async mintDecimals(mint) {
      const key = mint.toBase58();
      let pending = mintDecimals.get(key);
      if (!pending) {
        pending = getMint(connection, mint).then((account) => account.decimals).catch((error) => {
          mintDecimals.delete(key);
          throw error;
        });
        mintDecimals.set(key, pending);
      }
      return pending;
    },
    async balance(account) {
      try {
        return Number((await getAccount(connection, account)).amount);
      } catch (error) {
        if (error instanceof TokenAccountNotFoundError) return null;
        throw error;
      }
    },
    async balances(accounts) {
      const unique = [...new Map(accounts.map((account) => [account.toBase58(), account])).values()];
      const result = new Map<string, number | null>();
      const batches: PublicKey[][] = [];
      for (let index = 0; index < unique.length; index += 100) batches.push(unique.slice(index, index + 100));
      // Solana getMultipleAccounts 单次最多 100 个；两批并发避免大量池子压满 RPC。
      for (let index = 0; index < batches.length; index += 2) {
        await Promise.all(batches.slice(index, index + 2).map(async (batch) => {
          const infos = await connection.getMultipleAccountsInfo(batch);
          batch.forEach((account, offset) => {
            const info = infos[offset];
            result.set(account.toBase58(), info ? Number(unpackAccount(account, info).amount) : null);
          });
        }));
      }
      return result;
    },
  };
  tokenReaders.set(connection, reader);
  return reader;
}

function cachedDecimals(reader: TokenReader) {
  const cache = new Map<string, Promise<number>>();
  return (mint: PublicKey) => {
    const key = mint.toBase58();
    if (!cache.has(key)) cache.set(key, reader.mintDecimals(mint));
    return cache.get(key)!;
  };
}

async function requiredBalance(reader: TokenReader, account: PublicKey): Promise<number> {
  const balance = await reader.balance(account);
  if (balance == null) throw new Error(`金库账户不存在: ${account.toBase58()}`);
  return balance;
}

async function toPoolInfo(
  account: DecodedAccount,
  rewardAccounts: DecodedAccount[],
  reader: TokenReader,
  decimals: (mint: PublicKey) => Promise<number>,
): Promise<PoolInfo> {
  const stakingMint = accountField(account.account, "stakingMint", "staking_mint");
  const stakingDecimals = await decimals(stakingMint);
  const rewards: RewardConfigInfo[] = await Promise.all(
    rewardAccounts.map(async (reward) => {
      const rewardMint = accountField(reward.account, "rewardMint", "reward_mint");
      const rewardVault = accountField(reward.account, "rewardVault", "reward_vault");
      return {
        pubkey: reward.publicKey,
        pool: reward.account.pool,
        rewardMint,
        rewardVault,
        rewardRatePerSecond: accountField(
          reward.account,
          "rewardRatePerSecond",
          "reward_rate_per_second",
        ),
        accRewardPerShare: accountField(
          reward.account,
          "accRewardPerShare",
          "acc_reward_per_share",
        ),
        lastRewardTime: accountField(reward.account, "lastRewardTime", "last_reward_time"),
        freeBudget: accountField(reward.account, "freeBudget", "free_budget"),
        reservedUnclaimed: accountField(reward.account, "reservedUnclaimed", "reserved_unclaimed"),
        decimals: await decimals(rewardMint),
        vaultBalance: await requiredBalance(reader, rewardVault),
      };
    }),
  );

  return {
    pubkey: account.publicKey,
    admin: account.account.admin,
    stakingMint,
    stakingVault: accountField(account.account, "stakingVault", "staking_vault"),
    vaultAuthorityBump: accountField(account.account, "vaultAuthorityBump", "vault_authority_bump"),
    totalStaked: accountField(account.account, "totalStaked", "total_staked"),
    paused: account.account.paused,
    rewardsExhausted: accountField(account.account, "rewardsExhausted", "rewards_exhausted"),
    closing: accountField(account.account, "closing", "closing"),
    openUserStakes: accountField(account.account, "openUserStakes", "open_user_stakes"),
    openRewardEntries: accountField(account.account, "openRewardEntries", "open_reward_entries"),
    exhaustedAt: accountField(account.account, "exhaustedAt", "exhausted_at"),
    minStakeDuration: accountField(account.account, "minStakeDuration", "min_stake_duration"),
    pendingAdmin: accountField(account.account, "pendingAdmin", "pending_admin"),
    rewardCount: accountField(account.account, "rewardCount", "reward_count"),
    maxBoostBps: accountField(account.account, "maxBoostBps", "max_boost_bps"),
    boostMaxPeriod: accountField(account.account, "boostMaxPeriod", "boost_max_period"),
    totalBoostedShares: accountField(account.account, "totalBoostedShares", "total_boosted_shares"),
    stakingDecimals,
    rewards,
  };
}

/** Anchor 的 .all() 会整批解码；这里先取原始 RewardConfig，再逐个隔离已知旧账户。 */
async function loadRewardConfigs(
  program: StakingProgram,
  connection: Connection,
  pool?: PublicKey,
): Promise<{ rewards: DecodedAccount[]; legacyPools: PublicKey[] }> {
  const coder = program.coder.accounts;
  // coder 使用 IDL 中的原始账户名，不接受 namespace 的 camelCase 别名。
  const names =
    program.idl.accounts?.filter(
      (entry) => entry.name.replace(/_/g, "").toLowerCase() === "rewardconfig",
    ) ?? [];
  if (names.length !== 1) {
    throw new Error("IDL 中缺少唯一的 RewardConfig 账户定义");
  }
  const accountName = names[0].name;
  if (coder.size(accountName) !== CURRENT_REWARD_CONFIG_SIZE) {
    throw new Error("前端 RewardConfig IDL 不是 P1 版本，请同步真实 anchor build 生成的 IDL");
  }
  const { offset, bytes } = coder.memcmp(accountName);
  const filters = [
    { memcmp: { offset, bytes } },
    ...(pool ? [{ memcmp: { offset: 8, bytes: pool.toBase58() } }] : []),
  ];
  const accounts = await connection.getProgramAccounts(program.programId, {
    commitment: connection.commitment,
    filters,
  });
  const rewards: DecodedAccount[] = [];
  const legacyPools: PublicKey[] = [];

  for (const { pubkey, account } of accounts) {
    const data = account.data;
    if (data.length === CURRENT_REWARD_CONFIG_SIZE) {
      let decoded: any;
      try {
        decoded = coder.decode(accountName, data);
      } catch (error) {
        throw new Error(`当前 RewardConfig ${pubkey.toBase58()} 解码失败: ${String(error)}`);
      }
      const rewardMint = accountField(decoded, "rewardMint", "reward_mint");
      const [expectedPda] = PublicKey.findProgramAddressSync(
        [new TextEncoder().encode("reward_config"), decoded.pool.toBuffer(), rewardMint.toBuffer()],
        program.programId,
      );
      if (!expectedPda.equals(pubkey)) {
        throw new Error(
          `池子 ${decoded.pool.toBase58()} 的 RewardConfig PDA 不匹配：` +
            `实际 ${pubkey.toBase58()}，按 Reward Mint ${rewardMint.toBase58()} 应为 ${expectedPda.toBase58()}`,
        );
      }
      if (pool && !decoded.pool.equals(pool)) {
        throw new Error(`RewardConfig ${pubkey.toBase58()} 的 Pool 关联不匹配`);
      }
      rewards.push({ publicKey: pubkey, account: decoded });
      continue;
    }
    if (data.length === LEGACY_REWARD_CONFIG_SIZE) {
      // 两版共有的前缀只用于核对归属及 PDA，不读取任何旧版奖励数据。
      const ownerPool = new PublicKey(data.subarray(8, 40));
      const rewardMint = new PublicKey(data.subarray(40, 72));
      const [expectedPda] = PublicKey.findProgramAddressSync(
        [new TextEncoder().encode("reward_config"), ownerPool.toBuffer(), rewardMint.toBuffer()],
        program.programId,
      );
      if (!expectedPda.equals(pubkey) || (pool && !ownerPool.equals(pool))) {
        throw new Error(`旧版 RewardConfig ${pubkey.toBase58()} 的 Pool/PDA 关联不匹配`);
      }
      legacyPools.push(ownerPool);
      continue;
    }
    throw new Error(`RewardConfig ${pubkey.toBase58()} 长度 ${data.length} 不受支持`);
  }

  return { rewards, legacyPools };
}

async function loadPoolStates(program: StakingProgram, connection: Connection) {
  const names = program.idl.accounts?.filter(
    (entry) => entry.name.replace(/_/g, "").toLowerCase() === "poolstate",
  ) ?? [];
  if (names.length !== 1) throw new Error("IDL 中缺少唯一的 PoolState 账户定义");
  const name = names[0].name;
  const coder = program.coder.accounts;
  if (coder.size(name) !== CURRENT_POOL_STATE_SIZE) {
    throw new Error("前端 PoolState IDL 不是 P2-B 版本，请同步真实 anchor build 生成的 IDL");
  }
  const { offset, bytes } = coder.memcmp(name);
  const accounts = await connection.getProgramAccounts(program.programId, {
    commitment: connection.commitment,
    filters: [{ memcmp: { offset, bytes } }],
  });
  const pools: DecodedAccount[] = [];
  const legacyPools: PublicKey[] = [];
  for (const { pubkey, account } of accounts) {
    if (LEGACY_POOL_STATE_SIZES.includes(account.data.length)) {
      legacyPools.push(pubkey);
      continue;
    }
    if (account.data.length !== CURRENT_POOL_STATE_SIZE) {
      throw new Error(`PoolState ${pubkey.toBase58()} 长度 ${account.data.length} 不受支持`);
    }
    try {
      pools.push({ publicKey: pubkey, account: coder.decode(name, account.data) });
    } catch (error) {
      throw new Error(`当前 PoolState ${pubkey.toBase58()} 解码失败: ${String(error)}`);
    }
  }
  return { pools, legacyPools };
}

export type PoolStatesSnapshot = Awaited<ReturnType<typeof loadPoolStates>>;
export type PoolListSummary = Pick<PoolInfo,
  "pubkey" | "createdSlot" | "stakingMint" | "totalStaked" | "paused" |
  "rewardsExhausted" | "closing" | "rewardCount" | "minStakeDuration" |
  "maxBoostBps" | "totalBoostedShares"
>;

export function summarizePoolStates(states: PoolStatesSnapshot): PoolListSummary[] {
  return states.pools.map(({ publicKey, account }) => ({
    pubkey: publicKey,
    stakingMint: accountField(account, "stakingMint", "staking_mint"),
    totalStaked: accountField(account, "totalStaked", "total_staked"),
    paused: accountField(account, "paused", "paused"),
    rewardsExhausted: accountField(account, "rewardsExhausted", "rewards_exhausted"),
    closing: accountField(account, "closing", "closing"),
    rewardCount: accountField(account, "rewardCount", "reward_count"),
    minStakeDuration: accountField(account, "minStakeDuration", "min_stake_duration"),
    maxBoostBps: accountField(account, "maxBoostBps", "max_boost_bps"),
    totalBoostedShares: accountField(account, "totalBoostedShares", "total_boosted_shares"),
  }));
}

/** 首屏只读取 PoolState；RewardConfig、Vault 和创建 Slot 均不阻塞主体列表。 */
export function fetchPoolStates(program: StakingProgram, connection: Connection): Promise<PoolStatesSnapshot> {
  return loadPoolStates(program, connection);
}

/** Admin 下拉框只使用 PoolState：不读取奖励金库、Mint 或创建交易历史。 */
export async function fetchAdminPoolSummaries(program: StakingProgram, connection: Connection) {
  const { pools, legacyPools } = await loadPoolStates(program, connection);
  return {
    pools: pools.map(({ publicKey, account }) => ({
      pubkey: publicKey,
      status: getRecordedPoolStatus({
        closing: accountField(account, "closing", "closing"),
        paused: accountField(account, "paused", "paused"),
        rewardsExhausted: accountField(account, "rewardsExhausted", "rewards_exhausted"),
      }),
      rewardCount: accountField(account, "rewardCount", "reward_count") as number,
    })),
    unsupportedPools: legacyPools,
  };
}

/** 两次 getProgramAccounts 读取池子与原始奖励配置，避免按池重复扫描。 */
export async function fetchPoolsFromStates(
  program: StakingProgram,
  reader: TokenReader,
  connection: Connection,
  states: PoolStatesSnapshot,
  includeCreationSlots = false,
): Promise<PoolsSnapshot> {
  const { pools, legacyPools: legacyStates } = states;
  const { rewards, legacyPools: legacyRewards } = await loadRewardConfigs(program, connection);
  const poolKeys = new Set([...pools.map((item) => item.publicKey.toBase58()), ...legacyStates.map((item) => item.toBase58())]);
  const unsupportedKeys = new Set([...legacyStates, ...legacyRewards].map((item) => item.toBase58()));
  const byPool = new Map<string, DecodedAccount[]>();
  for (const reward of rewards) {
    const key = reward.account.pool.toBase58();
    if (!poolKeys.has(key)) throw new Error(`RewardConfig 关联未知池子: ${key}`);
    const group = byPool.get(key) ?? [];
    group.push(reward);
    byPool.set(key, group);
  }
  for (const key of unsupportedKeys) {
    if (!poolKeys.has(key)) throw new Error(`旧版 RewardConfig 关联未知池子: ${key}`);
    if (legacyRewards.some((rewardPool) => rewardPool.toBase58() === key) && byPool.has(key)) {
      throw new Error(`池子 ${key} 同时存在新旧 RewardConfig`);
    }
  }
  const decimals = cachedDecimals(reader);
  const supported: DecodedAccount[] = [];
  const unavailablePools: PoolsSnapshot["unavailablePools"] = [];
  for (const item of pools) {
    if (unsupportedKeys.has(item.publicKey.toBase58())) continue;
    const count = byPool.get(item.publicKey.toBase58())?.length ?? 0;
    const expectedCount = accountField(item.account, "rewardCount", "reward_count");
    if (count !== expectedCount) {
      unavailablePools.push({
        pool: item.publicKey,
        reason: `RewardConfig 数量不匹配（预期 ${expectedCount}，实际 ${count}）；无法确认池子版本`,
      });
      continue;
    }
    supported.push(item);
  }
  const vaults = supported.flatMap((item) =>
    (byPool.get(item.publicKey.toBase58()) ?? []).map((reward) =>
      accountField(reward.account, "rewardVault", "reward_vault") as PublicKey,
    ),
  );
  const balances = reader.balances ? await reader.balances(vaults) : null;
  const snapshotReader: TokenReader = balances ? {
    mintDecimals: reader.mintDecimals,
    balance: async (account) => balances.get(account.toBase58()) ?? null,
  } : reader;
  const poolInfos = await Promise.all(
    supported.map((item) =>
      toPoolInfo(item, byPool.get(item.publicKey.toBase58()) ?? [], snapshotReader, decimals),
    ),
  );
  if (includeCreationSlots) {
    const slots = await fetchPoolCreationSlots(program, connection, poolInfos.map((pool) => pool.pubkey));
    for (const pool of poolInfos) {
      const slot = slots.get(pool.pubkey.toBase58());
      if (slot != null) pool.createdSlot = slot;
    }
  }
  return {
    pools: sortPoolsByCreation(poolInfos),
    unsupportedPools: [...unsupportedKeys].map((key) => new PublicKey(key)),
    unavailablePools,
  };
}

export async function fetchPools(
  program: StakingProgram,
  reader: TokenReader,
  connection: Connection,
): Promise<PoolsSnapshot> {
  return fetchPoolsFromStates(program, reader, connection, await loadPoolStates(program, connection), true);
}

/** 创建 Slot 独立于可变账本刷新；缓存中的 Promise 防止同一池重复并发查历史。 */
export async function fetchPoolCreationSlots(
  program: StakingProgram,
  connection: Connection,
  pools: PublicKey[],
): Promise<Map<string, number | null>> {
  const slots = new Map<string, number | null>();
  for (let index = 0; index < pools.length; index += 4) {
    await Promise.all(pools.slice(index, index + 4).map(async (pool) => {
      slots.set(pool.toBase58(), await cachedPoolCreationSlot(
        connection, connection.rpcEndpoint, program.programId, pool,
        (base64) => program.coder.events.decode(base64),
      ));
    }));
  }
  return slots;
}

export async function fetchPoolPublic(
  program: StakingProgram,
  reader: TokenReader,
  poolPubkey: PublicKey,
  connection: Connection,
) {
  let [account, configs] = await Promise.all([
    connection.getAccountInfo(poolPubkey),
    loadRewardConfigs(program, connection, poolPubkey),
  ]);
  if (!account) throw new Error(`PoolState ${poolPubkey.toBase58()} 不存在`);
  if (!account.owner.equals(program.programId)) throw new Error(`PoolState ${poolPubkey.toBase58()} 所属程序不匹配`);
  if (LEGACY_POOL_STATE_SIZES.includes(account.data.length)) throw new UnsupportedPoolError(poolPubkey);
  if (account.data.length !== CURRENT_POOL_STATE_SIZE) {
    throw new Error(`PoolState ${poolPubkey.toBase58()} 长度 ${account.data.length} 不受支持`);
  }
  const names = program.idl.accounts?.filter((entry) => entry.name.replace(/_/g, "").toLowerCase() === "poolstate") ?? [];
  if (names.length !== 1 || program.coder.accounts.size(names[0].name) !== CURRENT_POOL_STATE_SIZE) {
    throw new Error("前端 PoolState IDL 不是 P2-B 版本，请同步真实 anchor build 生成的 IDL");
  }
  const decodePool = (data: Buffer): any => {
    try {
      return program.coder.accounts.decode(names[0].name, data);
    } catch (error) {
      throw new Error(`当前 PoolState ${poolPubkey.toBase58()} 解码失败: ${String(error)}`);
    }
  };
  let decoded = decodePool(account.data);
  if (configs.legacyPools.length > 0) throw new UnsupportedPoolError(poolPubkey);
  if (configs.rewards.length !== accountField(decoded, "rewardCount", "reward_count")) {
    // 两个 RPC 请求不是原子快照；仅在数量冲突时重新顺序读取，仍冲突则保留错误。
    account = await connection.getAccountInfo(poolPubkey);
    if (!account) throw new Error(`PoolState ${poolPubkey.toBase58()} 不存在`);
    if (!account.owner.equals(program.programId)) throw new Error(`PoolState ${poolPubkey.toBase58()} 所属程序不匹配`);
    if (LEGACY_POOL_STATE_SIZES.includes(account.data.length)) throw new UnsupportedPoolError(poolPubkey);
    if (account.data.length !== CURRENT_POOL_STATE_SIZE) {
      throw new Error(`PoolState ${poolPubkey.toBase58()} 长度 ${account.data.length} 不受支持`);
    }
    decoded = decodePool(account.data);
    configs = await loadRewardConfigs(program, connection, poolPubkey);
    if (configs.legacyPools.length > 0) throw new UnsupportedPoolError(poolPubkey);
    if (configs.rewards.length !== accountField(decoded, "rewardCount", "reward_count")) {
      throw new Error(`池子 ${poolPubkey.toBase58()} 的 RewardConfig 数量不匹配（池子记录 ${accountField(decoded, "rewardCount", "reward_count")}，查询到 ${configs.rewards.length}）`);
    }
  }
  const rewards = configs.rewards;
  const pool = await toPoolInfo(
    { publicKey: poolPubkey, account: decoded },
    rewards,
    reader,
    cachedDecimals(reader),
  );
  const stakingVaultBalance = await reader.balance(pool.stakingVault);
  if (stakingVaultBalance == null) throw new Error("质押金库账户不存在");
  return { pool, stakingVaultBalance, stakingDecimals: pool.stakingDecimals };
}
