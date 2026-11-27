import test from "node:test";
import assert from "node:assert/strict";
import { withPendingTransaction } from "../src/lib/transactionFeedback.ts";
import { translateError } from "../src/lib/errors.ts";

test("真实交易 Promise 结束前保持等待态，成功后移除等待态", async () => {
  const events = [];
  const feedback = {
    loading(message) {
      events.push(["loading", message]);
      return "pending-1";
    },
    dismiss(id) {
      events.push(["dismiss", id]);
    },
  };
  let resolve;
  const transaction = new Promise((done) => {
    resolve = done;
  });
  const result = withPendingTransaction(transaction, "等待钱包和链上结果", feedback);
  assert.deepEqual(events, [["loading", "等待钱包和链上结果"]]);
  resolve("signature");
  assert.equal(await result, "signature");
  assert.deepEqual(events.at(-1), ["dismiss", "pending-1"]);
});

test("交易失败也移除等待态，并保持原错误供 Hook 翻译", async () => {
  const events = [];
  const feedback = {
    loading() {
      events.push("loading");
      return "pending-2";
    },
    dismiss(id) {
      events.push(id);
    },
  };
  await assert.rejects(
    withPendingTransaction(
      Promise.reject(new Error("User rejected the request")),
      "等待",
      feedback,
    ),
    /User rejected/,
  );
  assert.deepEqual(events, ["loading", "pending-2"]);
  assert.match(translateError(new Error("User rejected the request")), /未发送/);
  assert.match(translateError(new Error("BlockhashNotFound")), /过期/);
  assert.match(translateError(new Error("Failed to fetch")), /RPC/);
  assert.match(translateError(new Error("Error Number: 6007")), /无权限/);
});
