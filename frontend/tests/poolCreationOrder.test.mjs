import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server.js";
import { tsImport } from "tsx/esm/api";
import BN from "bn.js";
import { BorshEventCoder } from "@coral-xyz/anchor";
import { PublicKey } from "@solana/web3.js";
import { readFileSync } from "node:fs";
import {
  cachedPoolCreationSlot,
  findPoolCreationSlot,
  sortPoolsByCreation,
} from "../src/lib/poolCreationOrder.ts";
import { notifyCreatedPool, poolDetailPath } from "../src/lib/navigation.ts";
import { shortenAddress } from "../src/lib/format.ts";

const key = (byte) => new PublicKey(new Uint8Array(32).fill(byte));
const signature = (name, slot, err = null) => ({ signature: name, slot, err, blockTime: null, memo: null });
const decodeEvent = (data) => data === "pool-init"
  ? { name: "poolInitializedEvent", data: { poolState: key(1) } }
  : null;

test("真实 P2-B IDL 可解出 PoolInitializedEvent 与 PoolState 地址", () => {
  const idl = JSON.parse(readFileSync(new URL("../src/lib/idl.json", import.meta.url), "utf8"));
  const discriminator = Buffer.from(idl.events.find((event) => event.name === "PoolInitializedEvent").discriminator);
  const payload = Buffer.concat([
    discriminator,
    key(1).toBuffer(),
    key(2).toBuffer(),
    key(3).toBuffer(),
    key(4).toBuffer(),
    Buffer.alloc(8),
  ]);
  const event = new BorshEventCoder(idl).decode(payload.toString("base64"));
  assert.equal(event.name.replace(/_/g, "").toLowerCase(), "poolinitializedevent");
  assert.equal((event.data.poolState ?? event.data.pool_state).toBase58(), key(1).toBase58());
});

test("只把经初始化事件核对的 Slot 作为创建顺序，忽略更早转账和失败交易", async () => {
  const calls = [];
  const connection = {
    getSignaturesForAddress: async (_pool, { before }) => {
      calls.push(before ?? "latest");
      return before ? [] : [signature("stake", 300), signature("init", 200), signature("pretransfer", 150), signature("failed", 100, { error: true })];
    },
    getParsedTransaction: async (name) => ({
      slot: name === "init" ? 200 : 150,
      meta: { err: null, logMessages: name === "init" ? ["Program data: pool-init"] : [] },
    }),
  };
  assert.equal(await findPoolCreationSlot(connection, key(1), decodeEvent), 200);
  assert.deepEqual(calls, ["latest", "failed"]);
});

test("事件归属不符或历史不可完整追溯时不伪造创建 Slot", async () => {
  const wrongPool = {
    getSignaturesForAddress: async (_pool, { before }) => before ? [] : [signature("init", 200)],
    getParsedTransaction: async () => ({ slot: 200, meta: { err: null, logMessages: ["Program data: pool-init"] } }),
  };
  assert.equal(await findPoolCreationSlot(wrongPool, key(2), decodeEvent), null);
  const truncated = {
    getSignaturesForAddress: async () => [signature("still-more", 10)],
    getParsedTransaction: async () => { throw new Error("不应读取未追溯到最早的历史"); },
  };
  assert.equal(await findPoolCreationSlot(truncated, key(1), decodeEvent), null);
});

test("已确认 Slot 跨刷新复用；未知池和同 Slot 使用确定性的备用顺序", async () => {
  let signatureReads = 0;
  const connection = {
    getSignaturesForAddress: async (_pool, { before }) => {
      signatureReads++;
      return before ? [] : [signature("init", 200)];
    },
    getParsedTransaction: async () => ({ slot: 200, meta: { err: null, logMessages: ["Program data: pool-init"] } }),
  };
  const cache = new Map();
  const params = [connection, "mock://chain", key(9), key(1), decodeEvent, cache];
  assert.equal(await cachedPoolCreationSlot(...params), 200);
  assert.equal(await cachedPoolCreationSlot(...params), 200);
  assert.equal(signatureReads, 2);

  const known = { pubkey: key(1), createdSlot: 200, rewards: [{}, {}] };
  const older = { pubkey: key(2), createdSlot: 100, rewards: [] };
  const unknownA = { pubkey: key(3), rewards: [] };
  const unknownB = { pubkey: key(4), rewards: [] };
  const first = sortPoolsByCreation([unknownB, older, unknownA, known]);
  const refresh = sortPoolsByCreation([unknownA, known, unknownB, older]);
  assert.deepEqual(first.map((pool) => pool.pubkey.toBase58()), refresh.map((pool) => pool.pubkey.toBase58()));
  assert.equal(first[0], known);
  assert.equal(first[1], older);
  assert.equal(known.rewards.length, 2);
  assert.deepEqual(
    sortPoolsByCreation([{ ...older, createdSlot: 200 }, known]).map((pool) => pool.pubkey.toBase58()),
    [known, older].map((pool) => pool.pubkey.toBase58()),
  );
});

test("只有创建成功结果才进入对应 Pool ID；失败或取消结果不跳转", () => {
  const paths = [];
  notifyCreatedPool(key(8), (pool) => paths.push(poolDetailPath(pool)));
  notifyCreatedPool(null, (pool) => paths.push(poolDetailPath(pool)));
  notifyCreatedPool(null, (pool) => paths.push(poolDetailPath(pool)));
  assert.deepEqual(paths, [`/pool/${key(8).toBase58()}`]);
});

test("池卡片明确区分 Pool ID 和 Stake Mint，并只显示已验证的创建 Slot", async () => {
  const { default: PoolCard } = await tsImport("../src/components/PoolCard.tsx", import.meta.url);
  const reward = (byte) => ({
    pubkey: key(byte + 10), rewardMint: key(byte), rewardRatePerSecond: new BN(0),
    freeBudget: new BN(100), reservedUnclaimed: new BN(0), vaultBalance: 100,
    decimals: 6, lastRewardTime: new BN(1),
  });
  const pool = {
    pubkey: key(1), stakingMint: key(3), stakingDecimals: 6, totalStaked: new BN(1000),
    totalBoostedShares: new BN(1000), minStakeDuration: new BN(0), maxBoostBps: 10000,
    rewardCount: 2, rewards: [reward(4), reward(5)], paused: false, rewardsExhausted: false, closing: false,
    createdSlot: 1234,
  };
  const render = (value = pool) => renderToStaticMarkup(React.createElement(StaticRouter, { location: "/" },
    React.createElement(PoolCard, { pool: value, details: value })));
  const html = render();
  assert.match(html, /池子地址/);
  assert.match(html, /质押代币 Mint/);
  assert.match(html, /总质押量/);
  assert.match(html, /运行中/);
  assert.match(html, /奖励代币.*2/);
  assert.ok(html.includes(shortenAddress(pool.pubkey, 8)));
  assert.ok(html.includes(shortenAddress(pool.stakingMint, 6)));
  assert.ok(html.includes("创建于 Slot"));
  assert.ok(html.includes(poolDetailPath(pool.pubkey)));
  delete pool.createdSlot;
  assert.ok(!render().includes("创建于 Slot"));
  const summaryHtml = renderToStaticMarkup(React.createElement(StaticRouter, { location: "/" },
    React.createElement(PoolCard, { pool })));
  assert.match(summaryHtml, /正在读取奖励数据/);
  assert.match(summaryHtml, /奖励代币.*2/);
  assert.ok(!summaryHtml.includes("可用预算"));
  assert.ok(!summaryHtml.includes("1000<"));
  assert.match(html, /可用预算/);
  assert.match(html, /已预留奖励/);
  assert.match(html, /金库余额/);
  const single = render({ ...pool, rewardCount: 1, rewards: [reward(4)] });
  assert.equal((single.match(/可用预算/g) ?? []).length, 1);
  assert.ok(!single.includes("另有"));
  const many = render({ ...pool, rewardCount: 3, rewards: [reward(4), reward(5), reward(6)] });
  assert.equal((many.match(/可用预算/g) ?? []).length, 2);
  assert.match(many, /另有 1 种奖励，查看详情/);
  assert.ok(!many.includes(reward(6).rewardMint.toBase58()));
});
