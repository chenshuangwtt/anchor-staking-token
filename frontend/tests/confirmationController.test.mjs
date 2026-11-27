import test from "node:test";
import assert from "node:assert/strict";
import { createConfirmationController } from "../src/lib/confirmationController.ts";
import { createTransactionGate } from "../src/lib/transactionGate.ts";

test("确认、取消和重复关闭请求只结算一次", async () => {
  const changes = [];
  const controller = createConfirmationController((request) => changes.push(request));
  const approved = controller.request({ title: "转移管理员" });
  assert.equal(changes.at(-1).options.title, "转移管理员");
  controller.settle(true);
  controller.settle(false);
  assert.equal(await approved, true);
  const cancelled = controller.request({ title: "最终销户" });
  controller.settle(false);
  assert.equal(await cancelled, false);
  assert.equal(changes.at(-1), null);
});

test("同一时间只允许一个确认，取消后不发送交易", async () => {
  const controller = createConfirmationController(() => {});
  let transactions = 0;
  const first = controller.request({ title: "紧急取回" });
  assert.equal(await controller.request({ title: "重复请求" }), false);
  controller.settle(false);
  if (await first) transactions++;
  assert.equal(transactions, 0);
  const second = controller.request({ title: "紧急取回" });
  controller.settle(true);
  if (await second) transactions++;
  assert.equal(transactions, 1);
});

test("调用方 Abort、Provider 卸载会安全返回 false", async () => {
  const controller = createConfirmationController(() => {});
  const caller = new AbortController();
  const pending = controller.request({ title: "提取奖励" }, caller.signal);
  caller.abort();
  assert.equal(await pending, false);
  assert.equal(await controller.request({ title: "已卸载" }, caller.signal), false);
  const unmounted = controller.request({ title: "永久关闭" });
  controller.dispose();
  assert.equal(await unmounted, false);
});

test("交易单飞锁在 Promise 未完成时拒绝第二次提交，完成后恢复", async () => {
  const gate = createTransactionGate();
  assert.equal(gate.enter(), true);
  assert.equal(gate.enter(), false);
  gate.leave();
  assert.equal(gate.enter(), true);
  gate.leave();
});
