import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, SYSVAR_CLOCK_PUBKEY } from "@solana/web3.js";
import { clockUnixTimestamp, waitForChainSecond } from "./chain-clock.ts";

const clockData = (timestamp) => {
  const data = Buffer.alloc(40);
  data.writeBigInt64LE(timestamp, 32);
  return data;
};

test("Clock Sysvar 使用链上秒字段并拒绝短数据", () => {
  assert.equal(clockUnixTimestamp(clockData(1234n)), 1234n);
  assert.throws(() => clockUnixTimestamp(Buffer.alloc(39)), /长度不足/);
});

test("等待真实 Clock 增长并发送不同的推进交易", async () => {
  let timestamp = 100n;
  let sends = 0;
  const connection = {
    async getAccountInfo(pubkey) {
      assert.equal(pubkey.toBase58(), SYSVAR_CLOCK_PUBKEY.toBase58());
      return { data: clockData(timestamp) };
    },
  };
  const provider = {
    wallet: { publicKey: Keypair.generate().publicKey },
    async sendAndConfirm(transaction) {
      assert.equal(transaction.instructions.length, 1);
      sends++;
      timestamp++;
    },
  };
  assert.equal(await waitForChainSecond(connection, provider, 100n, 3, 0), 101n);
  assert.equal(sends, 1);
});

test("Clock 不推进时明确失败，不伪造奖励时间", async () => {
  const connection = {
    async getAccountInfo() {
      return { data: clockData(100n) };
    },
  };
  const provider = {
    wallet: { publicKey: Keypair.generate().publicKey },
    async sendAndConfirm() {},
  };
  await assert.rejects(waitForChainSecond(connection, provider, 100n, 2, 0), /未推进/);
});
