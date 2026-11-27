import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicKey } from "@solana/web3.js";
import { tsImport } from "tsx/esm/api";
import { unstable_serialize } from "swr/infinite";
import { isAffectedQuery, queryKeys } from "../src/lib/queryKeys.ts";
import {
  HISTORY_PAGE_SIZE,
  createHistoryCache,
  fetchHistoryPage,
  historyPageKey,
  mergeHistoryPages,
} from "../src/lib/transactionHistory.ts";

const pool = new PublicKey(new Uint8Array(32).fill(7));
const otherPool = new PublicKey(new Uint8Array(32).fill(8));
const endpoint = "http://127.0.0.1:8899";
const signature = (name, slot, blockTime = null, transactionIndex) => ({
  signature: name,
  slot,
  blockTime,
  transactionIndex,
  err: null,
  memo: null,
});
const transaction = (events, blockTime = null) => ({
  blockTime,
  meta: {
    fee: 5_000,
    err: null,
    logMessages: events.map((event) => `Program data: ${event}`),
  },
});
const events = {
  pause: { name: "poolPausedEvent", data: { poolState: pool } },
  unstake: { name: "unstakeEvent", data: { poolState: pool, amount: 1 } },
  claim: { name: "claimEvent", data: { poolState: pool, amount: 488_000 } },
  other: { name: "claimEvent", data: { poolState: otherPool, amount: 1 } },
};
const decode = (encoded) => events[encoded] ?? null;
const { TransactionHistoryView, getClaimRewardMint } = await tsImport(
  "../src/components/TransactionHistory.tsx",
  import.meta.url,
);

test("同额双奖励 Claim 按各自事件 Mint 展示并可复制；缺失字段不猜测", async () => {
  const mintB = new PublicKey(new Uint8Array(32).fill(9));
  const mintC = new PublicKey(new Uint8Array(32).fill(10));
  const decoded = {
    claimB: { name: "claimEvent", data: { poolState: pool, amount: 488_000, rewardMint: mintB } },
    claimC: { name: "claimEvent", data: { poolState: pool, amount: 488_000, rewardMint: mintC } },
    claimUnknown: { name: "claimEvent", data: { poolState: pool, amount: 488_000 } },
  };
  const reader = {
    getSignaturesForAddress: async () => [
      signature("claim-C", 23), signature("claim-B", 22), signature("claim-unknown", 21),
    ],
    getParsedTransaction: async (name) => transaction([{
      "claim-C": "claimC", "claim-B": "claimB", "claim-unknown": "claimUnknown",
    }[name]]),
    getBlockTime: async () => null,
  };
  const page = await fetchHistoryPage(reader, pool, (encoded) => decoded[encoded] ?? null);
  const records = mergeHistoryPages([page]);
  assert.deepEqual(records.map((record) => record.signature), ["claim-C", "claim-B", "claim-unknown"]);
  assert.equal(getClaimRewardMint(records[0])?.toBase58(), mintC.toBase58());
  assert.equal(getClaimRewardMint(records[1])?.toBase58(), mintB.toBase58());
  assert.equal(getClaimRewardMint(records[2]), null);

  const html = renderToStaticMarkup(React.createElement(TransactionHistoryView, {
    pages: [page], isLoading: false, isValidating: false,
    hasMore: false, loadMore: () => {}, network: "localnet",
  }));
  const rows = [...html.matchAll(/<tr class="border-b border-border hover:bg-secondary">([\s\S]*?)<\/tr>/g)]
    .map((match) => match[1]);
  assert.equal(rows.length, 3);
  assert.match(rows[0], /claim-C/);
  assert.match(rows[0], new RegExp(`复制地址 ${mintC.toBase58()}`));
  assert.doesNotMatch(rows[0], new RegExp(mintB.toBase58()));
  assert.match(rows[1], /claim-B/);
  assert.match(rows[1], new RegExp(`复制地址 ${mintB.toBase58()}`));
  assert.match(rows[2], /claim-unknown/);
  assert.match(rows[2], /无法识别/);

});

test("原始 snake_case Mint 可识别，冲突或无效 Mint 均明确未知", () => {
  const mintB = new PublicKey(new Uint8Array(32).fill(9));
  const mintC = new PublicKey(new Uint8Array(32).fill(10));
  const record = { eventType: "claim", eventData: { reward_mint: mintB.toBase58() } };
  assert.equal(getClaimRewardMint(record)?.toBase58(), mintB.toBase58());
  assert.equal(getClaimRewardMint({ ...record, eventData: { rewardMint: mintB, reward_mint: mintC } }), null);
  assert.equal(getClaimRewardMint({ ...record, eventData: { rewardMint: "not-a-mint" } }), null);
  assert.equal(getClaimRewardMint({ ...record, eventType: "unstake" }), null);
});

test("SWR 分页根键在交易确认后按当前池刷新", () => {
  const getKey = (index, previous) => historyPageKey(endpoint, pool.toBase58(), index, previous);
  const rootKey = unstable_serialize(getKey);
  assert.equal(rootKey, `$inf$${queryKeys.history(endpoint, pool.toBase58())}`);
  assert.equal(isAffectedQuery(rootKey, endpoint, pool.toBase58()), true);
  assert.equal(isAffectedQuery(rootKey, endpoint, otherPool.toBase58()), false);
  assert.equal(
    isAffectedQuery(queryKeys.history(endpoint, pool.toBase58()), endpoint, pool.toBase58()),
    false,
  );
});

test("按池地址读取 Pause、Unstake 和最新 Claim；时间缺失不影响 slot 排序", async () => {
  const requested = [];
  const reader = {
    getSignaturesForAddress: async (address, options) => {
      requested.push([address.toBase58(), options.before]);
      return [
        signature("old-claim", 11),
        signature("5b86-latest-claim", 14),
        signature("pause", 13),
        signature("unstake", 12),
      ];
    },
    getParsedTransaction: async (name) =>
      ({
        "old-claim": transaction(["claim"]),
        "5b86-latest-claim": transaction(["claim"], 1_700_000_014),
        pause: transaction(["pause", "other"]),
        unstake: transaction(["unstake"]),
      })[name],
    getBlockTime: async (slot) => (slot === 13 ? 1_700_000_013 : null),
  };
  const page = await fetchHistoryPage(reader, pool, decode);
  const sorted = mergeHistoryPages([page]);
  assert.deepEqual(requested, [[pool.toBase58(), undefined]]);
  assert.deepEqual(
    sorted.map((record) => record.signature),
    ["5b86-latest-claim", "pause", "unstake", "old-claim"],
  );
  assert.deepEqual(
    sorted.map((record) => record.eventType),
    ["claim", "poolPaused", "unstake", "claim"],
  );
  assert.equal(sorted[0].blockTime, 1_700_000_014);
  assert.equal(sorted[0].blockTimeSource, "transaction");
  assert.equal(sorted[1].blockTime, 1_700_000_013);
  assert.equal(sorted[1].blockTimeSource, "block");
  assert.equal(sorted[2].blockTime, null);
  assert.equal(sorted[3].blockTime, null);
});

test("空事件首页仍可翻页；刷新后新页与旧页合并去重且新交易在前", async () => {
  const firstSignatures = Array.from({ length: HISTORY_PAGE_SIZE }, (_, index) =>
    signature(`unrelated-${index}`, 100 - index),
  );
  const latest = signature("5b86-latest-claim", 101);
  let newest = firstSignatures;
  const reader = {
    getSignaturesForAddress: async (_address, options) =>
      options.before ? [signature("older-unstake", 79)] : newest,
    getParsedTransaction: async (name) =>
      name === "5b86-latest-claim"
        ? transaction(["claim"])
        : name === "older-unstake"
          ? transaction(["unstake"])
          : transaction([]),
    getBlockTime: async () => null,
  };
  const cache = createHistoryCache();
  const empty = await fetchHistoryPage(reader, pool, decode, undefined, cache);
  assert.equal(empty.records.length, 0);
  assert.equal(empty.hasMore, true);
  assert.equal(
    historyPageKey(endpoint, pool.toBase58(), 0),
    `staking:history:${endpoint}:${pool}:latest`,
  );
  assert.equal(
    historyPageKey(endpoint, pool.toBase58(), 1, empty),
    `staking:history:${endpoint}:${pool}:unrelated-19`,
  );
  const older = await fetchHistoryPage(reader, pool, decode, empty.lastSignature, cache);
  assert.deepEqual(
    mergeHistoryPages([empty, older]).map((record) => record.signature),
    ["older-unstake"],
  );

  newest = [latest, ...firstSignatures.slice(0, HISTORY_PAGE_SIZE - 1)];
  const refreshed = await fetchHistoryPage(reader, pool, decode, undefined, cache);
  const merged = mergeHistoryPages([refreshed, older, older]);
  assert.deepEqual(
    merged.map((record) => record.signature),
    ["5b86-latest-claim", "older-unstake"],
  );
  assert.equal(historyPageKey(endpoint, pool.toBase58(), 2, older), null);
});

test("同 slot 优先交易索引；同一交易多事件保留，重复页不重复显示", () => {
  const row = (name, transactionIndex, eventIndex) => ({
    signature: name,
    slot: 42,
    transactionIndex,
    eventIndex,
    blockTime: null,
    eventType: "claim",
    eventData: {},
    fee: 1,
    success: true,
  });
  const pages = [
    { records: [row("older", 1, 0), row("newer", 2, 0), row("newer", 2, 1)], hasMore: true },
    { records: [row("newer", 2, 0)], hasMore: false },
  ];
  assert.deepEqual(
    mergeHistoryPages(pages).map((record) => `${record.signature}:${record.eventIndex}`),
    ["newer:0", "newer:1", "older:0"],
  );
});

test("交易详情 slot 与区块内签名顺序优先于摘要位置", async () => {
  const reader = {
    getSignaturesForAddress: async () => [signature("older", 44), signature("newer", 43)],
    getParsedTransaction: async (name) => ({
      ...transaction([name === "older" ? "pause" : "claim"]),
      slot: 44,
    }),
    getBlockTime: async () => null,
    getBlockSignatures: async () => ({ signatures: ["older", "newer"] }),
  };
  const page = await fetchHistoryPage(reader, pool, decode);
  assert.deepEqual(
    mergeHistoryPages([page]).map((record) => record.signature),
    ["newer", "older"],
  );
  assert.deepEqual(
    page.records.map((record) => record.slot),
    [44, 44],
  );
});

test("同 slot 无交易索引且区块顺序不可用时稳定保留 RPC 顺序", async () => {
  const reader = {
    getSignaturesForAddress: async () => [signature("first", 45), signature("second", 45)],
    getParsedTransaction: async () => ({ ...transaction(["claim"]), slot: 45 }),
    getBlockTime: async () => null,
    getBlockSignatures: async () => {
      throw new Error("block unavailable");
    },
  };
  const page = await fetchHistoryPage(reader, pool, decode);
  assert.deepEqual(
    mergeHistoryPages([page]).map((record) => record.signature),
    ["first", "second"],
  );
});

test("最终表格在跨页合并后排序，Localnet 模拟时间不显示成 1970", () => {
  const row = (signature, slot, eventType, blockTime, eventIndex = 0) => ({
    signature,
    slot,
    eventType,
    blockTime,
    eventIndex,
    eventData: { amount: 488_000 },
    fee: 5_000,
    success: true,
  });
  const older = row("oldClaim0.051", 10, "claim", 1_800_000);
  const pause = row("pauseOld", 11, "poolPaused", null);
  const unstake = row("unstakeNew", 12, "unstake", 1_800_002);
  const latest = row("5b86MaGQclaim", 13, "claim", 1_800_003);
  const pages = [
    { records: [older, pause], hasMore: true, lastSignature: "pauseOld" },
    { records: [unstake, latest, older], hasMore: false },
  ];
  const html = renderToStaticMarkup(
    React.createElement(TransactionHistoryView, {
      pages,
      isLoading: false,
      isValidating: false,
      hasMore: false,
      loadMore: () => {},
      network: "localnet",
    }),
  );
  const rowSignatures = [...html.matchAll(/<a[^>]*>([^<]+)<\/a>/g)].map((match) => match[1]);
  assert.deepEqual(
    rowSignatures.map((text) => text.slice(0, 8)),
    ["5b86MaGQ", "unstakeN", "pauseOld", "oldClaim"],
  );
  assert.equal(html.includes("1970"), false);
  assert.equal(html.includes("模拟时间"), true);
  assert.equal(html.includes("—"), true);
});

test("暂缺交易详情时报错且不缓存空结果，后续刷新可恢复", async () => {
  let available = false;
  const reader = {
    getSignaturesForAddress: async () => [signature("pause", 9)],
    getParsedTransaction: async () => (available ? transaction(["pause"]) : null),
    getBlockTime: async () => null,
  };
  const cache = createHistoryCache();
  await assert.rejects(fetchHistoryPage(reader, pool, decode, undefined, cache), /日志暂不可用/);
  assert.equal(cache.transactions.size, 0);
  available = true;
  const page = await fetchHistoryPage(reader, pool, decode, undefined, cache);
  assert.equal(page.records[0].eventType, "poolPaused");
});
