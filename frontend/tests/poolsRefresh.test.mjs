import test from "node:test";
import assert from "node:assert/strict";
import { PublicKey } from "@solana/web3.js";
import { BorshAccountsCoder } from "@coral-xyz/anchor";
import { readFileSync } from "node:fs";
import BN from "bn.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { fetchAdminPoolSummaries, fetchPoolCreationSlots, fetchPoolStates, fetchPools, fetchPoolsFromStates, fetchPoolPublic, rpcTokenReader, summarizePoolStates, UnsupportedPoolError } from "../src/lib/poolQueries.ts";
import { poolListState } from "../src/lib/poolListState.ts";
import { queryKeys, isAffectedQuery } from "../src/lib/queryKeys.ts";
import { QUERY_POLICY } from "../src/lib/queryPolicy.ts";

const key = (byte) => new PublicKey(new Uint8Array(32).fill(byte));

test("真实 Borsh coder 对 P1 RewardConfig 计算为 225 字节，并拒绝旧版 137 字节", async () => {
  const currentIdl = JSON.parse(
    readFileSync(new URL("../src/lib/idl.json", import.meta.url), "utf8"),
  );
  const oldIdl = structuredClone(currentIdl);
  const p1Fields = new Set([
    "free_budget",
    "reserved_unclaimed",
    "settled_pending_total",
    "emitted_total",
    "paid_total",
    "forfeited_total",
    "dust_reclaimed_total",
  ]);
  const fields = oldIdl.types.find((type) => type.name === "RewardConfig").type.fields;
  oldIdl.types.find((type) => type.name === "RewardConfig").type.fields = fields.filter(
    (field) => !p1Fields.has(field.name),
  );
  const currentCoder = new BorshAccountsCoder(currentIdl);
  assert.equal(currentCoder.size("RewardConfig"), 225);
  const oldCoder = new BorshAccountsCoder(oldIdl);
  assert.equal(oldCoder.size("RewardConfig"), 137);
  const account = {
    pool: key(5),
    reward_mint: key(4),
    reward_vault: key(11),
    reward_rate_per_second: new BN(1),
    acc_reward_per_share: new BN(0),
    last_reward_time: new BN(1),
    bump: 1,
    free_budget: new BN(0),
    reserved_unclaimed: new BN(0),
    settled_pending_total: new BN(0),
    emitted_total: new BN(0),
    paid_total: new BN(0),
    forfeited_total: new BN(0),
    dust_reclaimed_total: new BN(0),
  };
  const oldData = await oldCoder.encode("RewardConfig", account);
  const currentData = await currentCoder.encode("RewardConfig", account);
  assert.equal(oldData.length, 137);
  assert.equal(currentData.length, 225);
  assert.throws(() => currentCoder.decode("RewardConfig", oldData), /buffer length|offset/i);
  assert.equal(
    currentCoder.decode("RewardConfig", currentData).pool.toBase58(),
    account.pool.toBase58(),
  );
});

function fixture() {
  const programId = key(19);
  const stakeMint = key(3);
  const rewardMint = key(4);
  const pools = [key(5), key(6)].map((publicKey) => ({
    publicKey,
    account: {
      admin: key(7),
      stakingMint: stakeMint,
      stakingVault: key(8),
      vaultAuthorityBump: 1,
      totalStaked: new BN(100),
      paused: false,
      rewardsExhausted: false,
      closing: false,
      openUserStakes: 0,
      openRewardEntries: 0,
      exhaustedAt: new BN(0),
      minStakeDuration: new BN(0),
      pendingAdmin: PublicKey.default,
      rewardCount: 1,
      maxBoostBps: 10000,
      boostMaxPeriod: new BN(0),
      totalBoostedShares: new BN(100),
    },
  }));
  const rewards = pools.map((pool, index) => ({
    publicKey: PublicKey.findProgramAddressSync(
      [Buffer.from("reward_config"), pool.publicKey.toBuffer(), rewardMint.toBuffer()],
      programId,
    )[0],
    account: {
      pool: pool.publicKey,
      rewardMint,
      rewardVault: key(11 + index),
      rewardRatePerSecond: new BN(1),
      accRewardPerShare: new BN(0),
      lastRewardTime: new BN(1),
      freeBudget: new BN(1000),
      reservedUnclaimed: new BN(0),
    },
  }));
  let poolReads = 0;
  let rewardReads = 0;
  let mintReads = 0;
  let vaultReads = 0;
  let slotReads = 0;
  const rewardPoolFilters = [];
  let idlSize = 225;
  let poolIdlSize = 193;
  let accountName = "RewardConfig";
  let decodeFailure = false;
  let poolDecodeFailure = false;
  let rpcFailure = false;
  const rawReward = (reward, size = 225, address = reward.publicKey) => {
    const data = Buffer.alloc(size);
    reward.account.pool.toBuffer().copy(data, 8);
    reward.account.rewardMint.toBuffer().copy(data, 40);
    return { pubkey: address, account: { data } };
  };
  let rawAccounts = rewards.map((reward) => rawReward(reward));
  const rawPool = (pool, size = 193) => {
    const data = Buffer.alloc(size);
    pool.publicKey.toBuffer().copy(data, 8);
    return { pubkey: pool.publicKey, account: { data, owner: programId } };
  };
  let rawPools = pools.map((pool) => rawPool(pool));
  const program = {
    programId,
    idl: { accounts: [{ name: accountName }, { name: "PoolState" }] },
    coder: {
      accounts: {
        size: (name) => {
          if (name === "PoolState") return poolIdlSize;
          if (name !== accountName) throw new Error(`Account not found: ${name}`);
          return idlSize;
        },
        memcmp: (name) => {
          if (name === "PoolState") return { offset: 0, bytes: "pool_discriminator" };
          if (name !== accountName) throw new Error(`Account not found: ${name}`);
          return { offset: 0, bytes: "reward_discriminator" };
        },
        decode: (name, data) => {
          if (name === "PoolState") {
            if (poolDecodeFailure) throw new Error("Invalid account discriminator");
            if (data.length !== 193) throw new Error("Invalid PoolState length");
            const key = new PublicKey(data.subarray(8, 40));
            return pools.find((pool) => pool.publicKey.equals(key))?.account;
          }
          if (name !== accountName) throw new Error(`Account not found: ${name}`);
          if (decodeFailure) throw new Error("Unexpected P1 decode error");
          if (data.length !== 225) throw new Error("Trying to access beyond buffer length");
          const pool = new PublicKey(data.subarray(8, 40));
          const mint = new PublicKey(data.subarray(40, 72));
          return rewards.find((reward) => reward.account.pool.equals(pool) && reward.account.rewardMint.equals(mint))?.account;
        },
      },
    },
  };
  const connection = {
    rpcEndpoint: "mock://pools",
    commitment: "confirmed",
    getSignaturesForAddress: async () => { slotReads++; return []; },
    getParsedTransaction: async () => null,
    getAccountInfo: async (pubkey) => rawPools.find((pool) => pool.pubkey.equals(pubkey))?.account ?? null,
    getProgramAccounts: async (_programId, options) => {
      if (rpcFailure) throw new Error("RPC unavailable");
      if (options.filters[0].memcmp.bytes === program.coder.accounts.memcmp("PoolState").bytes) {
        poolReads++;
        return rawPools;
      }
      rewardReads++;
      const poolFilter = options.filters.find((filter) => filter.memcmp.offset === 8);
      rewardPoolFilters.push(poolFilter?.memcmp.bytes ?? null);
      return poolFilter
        ? rawAccounts.filter(
            ({ account }) =>
              new PublicKey(account.data.subarray(8, 40)).toBase58() === poolFilter.memcmp.bytes,
          )
        : rawAccounts;
    },
  };
  const reader = {
    mintDecimals: async () => {
      mintReads++;
      return 6;
    },
    balance: async () => { vaultReads++; return 1000; },
  };
  return {
    program,
    connection,
    reader,
    pools,
    rewards,
    rawReward,
    rawPool,
    setRawAccounts: (value) => {
      rawAccounts = value;
    },
    setRawPools: (value) => {
      rawPools = value;
    },
    setPoolIdlSize: (value) => {
      poolIdlSize = value;
    },
    setIdlSize: (value) => {
      idlSize = value;
    },
    setAccountName: (value) => {
      accountName = value;
      program.idl.accounts[0].name = value;
    },
    setDecodeFailure: (value) => {
      decodeFailure = value;
    },
    setPoolDecodeFailure: (value) => {
      poolDecodeFailure = value;
    },
    setRpcFailure: (value) => {
      rpcFailure = value;
    },
    counts: () => ({ poolReads, rewardReads, mintReads, vaultReads, slotReads }),
    rewardPoolFilters,
  };
}

test("Pools 首屏只读取 PoolState，后续批量加载奖励并独立缓存创建 Slot", async () => {
  const f = fixture();
  f.connection.rpcEndpoint = "mock://staged-pools";
  const states = await fetchPoolStates(f.program, f.connection);
  assert.equal(summarizePoolStates(states).length, 2);
  assert.deepEqual(f.counts(), { poolReads: 1, rewardReads: 0, mintReads: 0, vaultReads: 0, slotReads: 0 });
  let batchCalls = 0;
  const reader = { ...f.reader, balances: async (accounts) => {
    batchCalls++;
    return new Map(accounts.map((account) => [account.toBase58(), 1000]));
  } };
  const details = await fetchPoolsFromStates(f.program, reader, f.connection, states);
  assert.equal(details.pools.length, 2);
  assert.equal(batchCalls, 1);
  assert.deepEqual(f.counts(), { poolReads: 1, rewardReads: 1, mintReads: 2, vaultReads: 0, slotReads: 0 });
  const poolKeys = details.pools.map((pool) => pool.pubkey);
  await fetchPoolCreationSlots(f.program, f.connection, poolKeys);
  await fetchPoolCreationSlots(f.program, f.connection, poolKeys);
  assert.equal(f.counts().slotReads, 2);
  f.connection.rpcEndpoint = "mock://concurrent-slots";
  await Promise.all([
    fetchPoolCreationSlots(f.program, f.connection, poolKeys),
    fetchPoolCreationSlots(f.program, f.connection, poolKeys),
  ]);
  assert.equal(f.counts().slotReads, 4);
});

test("奖励 Vault 使用最多 100 账户一批、最多两批并发的 getMultipleAccounts", async () => {
  const data = Buffer.alloc(165);
  data.writeBigUInt64LE(123n, 64);
  data[108] = 1;
  const batchSizes = [];
  let active = 0;
  let maxActive = 0;
  const connection = { getMultipleAccountsInfo: async (accounts) => {
    batchSizes.push(accounts.length);
    active++;
    maxActive = Math.max(maxActive, active);
    await Promise.resolve();
    active--;
    return accounts.map(() => ({ owner: TOKEN_PROGRAM_ID, data }));
  } };
  const addresses = Array.from({ length: 201 }, (_, index) => key(index + 1));
  const balances = await rpcTokenReader(connection).balances([...addresses, addresses[0]]);
  assert.deepEqual(batchSizes, [100, 100, 1]);
  assert.equal(maxActive, 2);
  assert.equal(balances.size, 201);
  assert.equal(balances.get(addresses[0].toBase58()), 123);
});

test("Admin 初次进入只扫描 PoolState，不读取其他池详情、Mint、Vault 或创建 Slot", async () => {
  const f = fixture();
  const summary = await fetchAdminPoolSummaries(f.program, f.connection);
  assert.equal(summary.pools.length, 2);
  assert.deepEqual(summary.pools.map((pool) => [pool.status, pool.rewardCount]), [["Active", 1], ["Active", 1]]);
  assert.deepEqual(f.counts(), { poolReads: 1, rewardReads: 0, mintReads: 0, vaultReads: 0, slotReads: 0 });

  // 切换 Admin 标签不调用查询函数；只有选择池子后按该池地址读取详情。
  const selected = await fetchPoolPublic(f.program, f.reader, f.pools[0].publicKey, f.connection);
  assert.ok(selected.pool.pubkey.equals(f.pools[0].publicKey));
  assert.equal(selected.pool.rewards.length, 1);
  assert.deepEqual(f.counts(), { poolReads: 1, rewardReads: 1, mintReads: 2, vaultReads: 2, slotReads: 0 });
  assert.deepEqual(f.rewardPoolFilters, [f.pools[0].publicKey.toBase58()]);
});

test("相同 Connection 的 Mint decimals 跨刷新去重，失败后允许重试且网络不串缓存", async () => {
  const mint = key(22);
  const data = Buffer.alloc(82);
  data[44] = 6;
  data[45] = 1;
  let reads = 0;
  let fail = true;
  const connection = {
    getAccountInfo: async () => {
      reads++;
      if (fail) throw new Error("RPC unavailable");
      return { owner: TOKEN_PROGRAM_ID, data };
    },
  };
  const reader = rpcTokenReader(connection);
  assert.equal(rpcTokenReader(connection), reader);
  await assert.rejects(reader.mintDecimals(mint), /RPC unavailable/);
  fail = false;
  assert.deepEqual(await Promise.all([reader.mintDecimals(mint), reader.mintDecimals(mint)]), [6, 6]);
  assert.equal(await reader.mintDecimals(mint), 6);
  assert.equal(reads, 2);
  const other = { getAccountInfo: async () => { reads++; return { owner: TOKEN_PROGRAM_ID, data }; } };
  assert.equal(await rpcTokenReader(other).mintDecimals(mint), 6);
  assert.equal(reads, 3);
});

test("Admin 摘要保留四种链上状态、旧池隔离，RPC 和解码错误不会伪装为空列表", async () => {
  const f = fixture();
  f.pools[0].account.paused = true;
  f.pools[1].account.rewardsExhausted = true;
  let result = await fetchAdminPoolSummaries(f.program, f.connection);
  assert.deepEqual(result.pools.map((pool) => pool.status), ["Paused", "Rewards Exhausted"]);
  f.pools[0].account.closing = true;
  f.pools[1].account.rewardsExhausted = false;
  result = await fetchAdminPoolSummaries(f.program, f.connection);
  assert.deepEqual(result.pools.map((pool) => pool.status), ["Closing", "Active"]);
  delete f.pools[1].account.rewardsExhausted;
  f.pools[1].account.rewards_exhausted = true;
  result = await fetchAdminPoolSummaries(f.program, f.connection);
  assert.equal(result.pools[1].status, "Rewards Exhausted");
  f.setRawPools([f.rawPool(f.pools[0], 184), f.rawPool(f.pools[1])]);
  result = await fetchAdminPoolSummaries(f.program, f.connection);
  assert.equal(result.pools.length, 1);
  assert.equal(result.unsupportedPools.length, 1);
  f.setRpcFailure(true);
  await assert.rejects(fetchAdminPoolSummaries(f.program, f.connection), /RPC unavailable/);
  f.setRpcFailure(false);
  f.setPoolDecodeFailure(true);
  await assert.rejects(fetchAdminPoolSummaries(f.program, f.connection), /Invalid account discriminator/);
});

test("两个链上 Pool 与各自 RewardConfig 均可映射，不按钱包过滤", async () => {
  const { program, reader, connection, counts } = fixture();
  const result = await fetchPools(program, reader, connection);
  assert.equal(result.pools.length, 2);
  assert.equal(result.unsupportedPools.length, 0);
  assert.equal(result.unavailablePools.length, 0);
  assert.equal(result.pools[0].rewards.length, 1);
  assert.equal(result.pools[1].rewards[0].pool.toBase58(), result.pools[1].pubkey.toBase58());
  assert.deepEqual(counts(), { poolReads: 1, rewardReads: 1, mintReads: 2, vaultReads: 2, slotReads: 2 });
  assert.equal(poolListState(true, result.pools.length, null), "ready");
});

test("PoolState 返回顺序变化时按已验证创建 Slot 排列，并缓存签名查询", async () => {
  const f = fixture();
  f.connection.rpcEndpoint = "mock://creation-order-integration";
  const slots = new Map([
    [f.pools[0].publicKey.toBase58(), 100],
    [f.pools[1].publicKey.toBase58(), 200],
  ]);
  let signatureReads = 0;
  f.connection.getSignaturesForAddress = async (pubkey, { before }) => {
    signatureReads++;
    return before ? [] : [{ signature: pubkey.toBase58(), slot: slots.get(pubkey.toBase58()), err: null }];
  };
  f.connection.getParsedTransaction = async (signature) => ({
    slot: slots.get(signature),
    meta: { err: null, logMessages: [`Program data: ${signature}`] },
  });
  f.program.coder.events = { decode: (encoded) => ({ name: "poolInitializedEvent", data: { poolState: new PublicKey(encoded) } }) };
  f.setRawPools([f.rawPool(f.pools[1]), f.rawPool(f.pools[0])]);
  const first = await fetchPools(f.program, f.reader, f.connection);
  assert.deepEqual(first.pools.map((pool) => pool.createdSlot), [200, 100]);
  assert.equal(first.pools[0].pubkey.toBase58(), f.pools[1].publicKey.toBase58());
  f.setRawPools([f.rawPool(f.pools[0]), f.rawPool(f.pools[1])]);
  const refreshed = await fetchPools(f.program, f.reader, f.connection);
  assert.deepEqual(refreshed.pools.map((pool) => pool.pubkey.toBase58()), first.pools.map((pool) => pool.pubkey.toBase58()));
  assert.equal(signatureReads, 4);
});

test("成功读取零 Pool 才显示空状态", async () => {
  const { program, reader, connection, setRawAccounts, setRawPools } = fixture();
  setRawPools([]);
  setRawAccounts([]);
  assert.deepEqual(await fetchPools(program, reader, connection), {
    pools: [],
    unsupportedPools: [],
    unavailablePools: [],
  });
  assert.equal(poolListState(true, 0, null), "empty");
  assert.equal(poolListState(false, 0, null), "loading");
});

test("混合新旧账户：只隔离 PDA 归属正确的旧池，新池仍可展示", async () => {
  const { program, reader, connection, pools, rewards, rawReward, setRawAccounts } = fixture();
  setRawAccounts([rawReward(rewards[0], 137), rawReward(rewards[1])]);
  const result = await fetchPools(program, reader, connection);
  assert.deepEqual(
    result.pools.map((pool) => pool.pubkey.toBase58()),
    [pools[1].publicKey.toBase58()],
  );
  assert.deepEqual(
    result.unsupportedPools.map((pool) => pool.toBase58()),
    [pools[0].publicKey.toBase58()],
  );
  assert.equal(result.unavailablePools.length, 0);
  assert.equal(poolListState(true, 1, null, 1), "ready");
  assert.equal(poolListState(true, 0, null, 1), "unsupported");
  await assert.rejects(
    fetchPoolPublic(program, reader, pools[0].publicKey, connection),
    UnsupportedPoolError,
  );
  assert.equal(
    (await fetchPoolPublic(program, reader, pools[1].publicKey, connection)).pool.pubkey.toBase58(),
    pools[1].publicKey.toBase58(),
  );
});

test("旧 PoolState 搭配 225 字节 P1 RewardConfig 时仍隔离旧池", async () => {
  const f = fixture();
  f.setRawPools([f.rawPool(f.pools[0], 175), f.rawPool(f.pools[1])]);
  const result = await fetchPools(f.program, f.reader, f.connection);
  assert.deepEqual(result.pools.map((pool) => pool.pubkey.toBase58()), [f.pools[1].publicKey.toBase58()]);
  assert.deepEqual(result.unsupportedPools.map((pool) => pool.toBase58()), [f.pools[0].publicKey.toBase58()]);
  await assert.rejects(fetchPoolPublic(f.program, f.reader, f.pools[0].publicKey, f.connection), UnsupportedPoolError);
});

test("184 字节 P2-A PoolState 与 193 字节 P2-B 池子混用时只显示新版", async () => {
  const f = fixture();
  f.setRawPools([f.rawPool(f.pools[0], 184), f.rawPool(f.pools[1])]);
  const result = await fetchPools(f.program, f.reader, f.connection);
  assert.deepEqual(result.pools.map((pool) => pool.pubkey.toBase58()), [f.pools[1].publicKey.toBase58()]);
  assert.deepEqual(result.unsupportedPools.map((pool) => pool.toBase58()), [f.pools[0].publicKey.toBase58()]);
  await assert.rejects(fetchPoolPublic(f.program, f.reader, f.pools[0].publicKey, f.connection), UnsupportedPoolError);
});

test("运行时 IDL 账户名为 reward_config 时，coder 不会查找不存在的 RewardConfig", async () => {
  const f = fixture();
  f.setAccountName("reward_config");
  f.setRawAccounts([f.rawReward(f.rewards[0], 137), f.rawReward(f.rewards[1])]);
  const result = await fetchPools(f.program, f.reader, f.connection);
  assert.deepEqual(
    result.pools.map((pool) => pool.pubkey.toBase58()),
    [f.pools[1].publicKey.toBase58()],
  );
  assert.deepEqual(
    result.unsupportedPools.map((pool) => pool.toBase58()),
    [f.pools[0].publicKey.toBase58()],
  );
});

test("P2-B Borsh 布局与旧版账户同时存在时只展示新池", async () => {
  const f = fixture();
  const idl = JSON.parse(readFileSync(new URL("../src/lib/idl.json", import.meta.url), "utf8"));
  const poolFields = idl.types.find((type) => type.name === "PoolState").type.fields;
  // 测试夹具补齐待由 WSL anchor build 生成的 P2-B 字段；不写入或冒充生成 IDL。
  if (!poolFields.some((field) => field.name === "closing")) {
    poolFields.push(
      { name: "closing", type: "bool" },
      { name: "open_user_stakes", type: "u32" },
      { name: "open_reward_entries", type: "u32" },
    );
  }
  assert.equal(poolFields.filter((field) => field.name === "rewards_exhausted").length, 1);
  assert.equal(poolFields.filter((field) => field.name === "exhausted_at").length, 1);
  const legacyIdl = structuredClone(idl);
  legacyIdl.types.find((type) => type.name === "PoolState").type.fields =
    legacyIdl.types.find((type) => type.name === "PoolState").type.fields.filter(
      (field) => !["rewards_exhausted", "exhausted_at", "closing", "open_user_stakes", "open_reward_entries"].includes(field.name),
    );
  const p1Names = new Set([
    "free_budget",
    "reserved_unclaimed",
    "settled_pending_total",
    "emitted_total",
    "paid_total",
    "forfeited_total",
    "dust_reclaimed_total",
  ]);
  const legacyType = legacyIdl.types.find((type) => type.name === "RewardConfig");
  legacyType.type.fields = legacyType.type.fields.filter((field) => !p1Names.has(field.name));
  const currentCoder = new BorshAccountsCoder(idl);
  const legacyCoder = new BorshAccountsCoder(legacyIdl);
  assert.equal(currentCoder.size("PoolState"), 193);
  assert.equal(legacyCoder.size("PoolState"), 175);
  const encodedAccount = (reward) => ({
    pool: reward.account.pool,
    reward_mint: reward.account.rewardMint,
    reward_vault: reward.account.rewardVault,
    reward_rate_per_second: reward.account.rewardRatePerSecond,
    acc_reward_per_share: reward.account.accRewardPerShare,
    last_reward_time: reward.account.lastRewardTime,
    bump: 1,
    free_budget: new BN(0),
    reserved_unclaimed: new BN(0),
    settled_pending_total: new BN(0),
    emitted_total: new BN(0),
    paid_total: new BN(0),
    forfeited_total: new BN(0),
    dust_reclaimed_total: new BN(0),
  });
  f.program.idl = idl;
  f.program.coder.accounts = currentCoder;
  f.setRawPools(await Promise.all(f.pools.map(async (pool, index) => ({
    pubkey: pool.publicKey,
    account: {
      owner: f.program.programId,
      data: await (index === 0 ? legacyCoder : currentCoder).encode("PoolState", {
            admin: pool.account.admin,
            staking_mint: pool.account.stakingMint,
            staking_vault: pool.account.stakingVault,
            vault_authority_bump: pool.account.vaultAuthorityBump,
            total_staked: pool.account.totalStaked,
            paused: pool.account.paused,
            rewards_exhausted: pool.account.rewardsExhausted,
            exhausted_at: pool.account.exhaustedAt,
            min_stake_duration: pool.account.minStakeDuration,
            pending_admin: pool.account.pendingAdmin,
            reward_count: pool.account.rewardCount,
            max_boost_bps: 10000,
            boost_max_period: new BN(0),
            total_boosted_shares: pool.account.totalBoostedShares,
            closing: pool.account.closing,
            open_user_stakes: pool.account.openUserStakes,
            open_reward_entries: pool.account.openRewardEntries,
      }),
    },
  }))));
  f.setRawAccounts([
    {
      pubkey: f.rewards[0].publicKey,
      account: { data: await legacyCoder.encode("RewardConfig", encodedAccount(f.rewards[0])) },
    },
    {
      pubkey: f.rewards[1].publicKey,
      account: { data: await currentCoder.encode("RewardConfig", encodedAccount(f.rewards[1])) },
    },
  ]);
  const result = await fetchPools(f.program, f.reader, f.connection);
  assert.deepEqual(
    result.pools.map((pool) => pool.pubkey.toBase58()),
    [f.pools[1].publicKey.toBase58()],
  );
  assert.deepEqual(
    result.unsupportedPools.map((pool) => pool.toBase58()),
    [f.pools[0].publicKey.toBase58()],
  );
});

test("旧池无可用 RewardConfig 时单独报出缺失，新池仍显示", async () => {
  const f = fixture();
  f.setRawAccounts([f.rawReward(f.rewards[1])]);
  const result = await fetchPools(f.program, f.reader, f.connection);
  assert.deepEqual(
    result.pools.map((pool) => pool.pubkey.toBase58()),
    [f.pools[1].publicKey.toBase58()],
  );
  assert.equal(result.unsupportedPools.length, 0);
  assert.equal(result.unavailablePools[0].pool.toBase58(), f.pools[0].publicKey.toBase58());
  assert.match(result.unavailablePools[0].reason, /预期 1，实际 0/);
  await assert.rejects(
    fetchPoolPublic(f.program, f.reader, f.pools[0].publicKey, f.connection),
    /RewardConfig 数量不匹配/,
  );
});

test("详情页跨时点读到新 RewardConfig 和旧 PoolState 时重读后恢复", async () => {
  const f = fixture();
  const mint = key(33);
  const second = {
    publicKey: PublicKey.findProgramAddressSync(
      [Buffer.from("reward_config"), f.pools[0].publicKey.toBuffer(), mint.toBuffer()],
      f.program.programId,
    )[0],
    account: { ...f.rewards[0].account, rewardMint: mint, rewardVault: key(34) },
  };
  f.rewards.push(second);
  f.setRawAccounts([f.rawReward(f.rewards[0]), f.rawReward(f.rewards[1]), f.rawReward(second)]);
  const originalGetAccountInfo = f.connection.getAccountInfo;
  let poolReads = 0;
  f.connection.getAccountInfo = async (address) => {
    poolReads++;
    if (poolReads === 2) f.pools[0].account.rewardCount = 2;
    return originalGetAccountInfo(address);
  };

  const result = await fetchPoolPublic(f.program, f.reader, f.pools[0].publicKey, f.connection);
  assert.equal(result.pool.rewardCount, 2);
  assert.equal(result.pool.rewards.length, 2);
  assert.equal(poolReads, 2);
  assert.equal(f.counts().rewardReads, 2);
});

test("当前账户 PDA 不符时报告池子、错误地址与应有地址", async () => {
  const f = fixture();
  const wrongAddress = key(25);
  f.setRawAccounts([f.rawReward(f.rewards[0]), f.rawReward(f.rewards[1], 225, wrongAddress)]);
  await assert.rejects(fetchPools(f.program, f.reader, f.connection), (error) => {
    assert.match(error.message, /RewardConfig PDA 不匹配/);
    assert.ok(error.message.includes(f.pools[1].publicKey.toBase58()));
    assert.ok(error.message.includes(wrongAddress.toBase58()));
    assert.ok(error.message.includes(f.rewards[1].publicKey.toBase58()));
    return true;
  });
});

test("只有旧池时保留 Unsupported 提示，不显示 No pools found", async () => {
  const { program, reader, connection, rewards, rawReward, setRawAccounts } = fixture();
  setRawAccounts(rewards.map((reward) => rawReward(reward, 137)));
  const result = await fetchPools(program, reader, connection);
  assert.equal(result.pools.length, 0);
  assert.equal(result.unsupportedPools.length, 2);
  assert.equal(poolListState(true, 0, null, result.unsupportedPools.length), "unsupported");
});

test("RPC 与 PoolState 解码异常均向上传递，不伪装为无池子", async () => {
  const { program, reader, connection, setRpcFailure, setPoolDecodeFailure } = fixture();
  setRpcFailure(true);
  await assert.rejects(fetchPools(program, reader, connection), /RPC unavailable/);
  setRpcFailure(false);
  setPoolDecodeFailure(true);
  await assert.rejects(fetchPools(program, reader, connection), /Invalid account discriminator/);
  assert.equal(poolListState(false, 0, new Error("RPC unavailable")), "error");
  assert.equal(poolListState(true, 2, new Error("RPC unavailable")), "stale");
  assert.equal(poolListState(true, 0, new Error("RPC unavailable")), "error");
});

test("当前账户解码错误、未知长度或伪造旧 PDA 不得被吞掉", async () => {
  const f = fixture();
  f.setDecodeFailure(true);
  await assert.rejects(
    fetchPools(f.program, f.reader, f.connection),
    /当前 RewardConfig .*解码失败/,
  );
  f.setDecodeFailure(false);
  f.setRawAccounts([f.rawReward(f.rewards[0], 224)]);
  await assert.rejects(fetchPools(f.program, f.reader, f.connection), /长度 224 不受支持/);
  f.setRawAccounts([f.rawReward(f.rewards[0], 137, key(25))]);
  await assert.rejects(fetchPools(f.program, f.reader, f.connection), /Pool\/PDA 关联不匹配/);
});

test("旧 IDL 不会把当前 RewardConfig 误判为兼容账户", async () => {
  const f = fixture();
  f.setIdlSize(137);
  await assert.rejects(fetchPools(f.program, f.reader, f.connection), /IDL 不是 P1 版本/);
});

test("公开列表键与钱包无关；私有数据按网络、池子和钱包隔离", () => {
  const rpcA = "http://127.0.0.1:8899";
  const rpcB = "https://api.devnet.solana.com";
  assert.equal(queryKeys.pools(rpcA), queryKeys.pools(rpcA));
  assert.notEqual(queryKeys.pools(rpcA), queryKeys.pools(rpcB));
  assert.notEqual(queryKeys.pool(rpcA, "pool-a"), queryKeys.pool(rpcA, "pool-b"));
  assert.notEqual(
    queryKeys.position(rpcA, "pool-a", "wallet-a"),
    queryKeys.position(rpcA, "pool-a", "wallet-b"),
  );
  assert.notEqual(
    queryKeys.position(rpcA, "pool-a", "wallet-a", "reward-1"),
    queryKeys.position(rpcA, "pool-a", "wallet-a", "reward-2"),
  );
});

test("已确认交易仅刷新当前网络的列表、池子、钱包仓位与历史", () => {
  const rpc = "http://127.0.0.1:8899";
  const keys = [
    queryKeys.pools(rpc),
    queryKeys.poolDetails(rpc, "pool-a:1"),
    queryKeys.poolDetails(rpc, "pool-b:1"),
    queryKeys.adminPools(rpc, "program-a"),
    queryKeys.pool(rpc, "pool-a"),
    queryKeys.position(rpc, "pool-a", "wallet-a", "reward-1"),
    `$inf$${queryKeys.history(rpc, "pool-a")}`,
    queryKeys.pool(rpc, "pool-b"),
    queryKeys.position(rpc, "pool-a", "wallet-b"),
    `$inf$${queryKeys.history(rpc, "pool-b")}`,
    queryKeys.pools("other-rpc"),
    queryKeys.poolDetails("other-rpc", "pool-a:1"),
    queryKeys.adminPools("other-rpc", "program-a"),
  ];
  assert.deepEqual(
    keys.filter((candidate) => isAffectedQuery(candidate, rpc, "pool-a", "wallet-a")),
    [keys[0], keys[1], ...keys.slice(3, 7)],
  );
});

test("兜底轮询低频且隐藏或离线时暂停，重新聚焦会校验", () => {
  assert.equal(QUERY_POLICY.pools.refreshInterval, 60_000);
  assert.equal(QUERY_POLICY.detail.refreshInterval, 30_000);
  assert.equal(QUERY_POLICY.history.refreshInterval, 60_000);
  for (const policy of Object.values(QUERY_POLICY)) {
    assert.equal(policy.refreshWhenHidden, false);
    assert.equal(policy.refreshWhenOffline, false);
    assert.equal(policy.revalidateOnFocus, true);
    assert.ok(policy.dedupingInterval > 0);
  }
});
