import test from "node:test";
import assert from "node:assert/strict";
import { expectRejects } from "./expect-rejects.ts";

test("交易实际成功时负例必须失败", async () => {
  await assert.rejects(expectRejects(Promise.resolve("signature"), "Unauthorized"), /交易实际成功/);
});

test("链上返回预期错误时负例通过", async () => {
  await expectRejects(
    Promise.reject({ error: { errorCode: { code: "Unauthorized" } } }),
    "Unauthorized",
  );
  await expectRejects(
    Promise.reject(new Error("AnchorError. Error Code: Unauthorized.")),
    "Unauthorized",
  );
});

test("非预期错误不能冒充预期链上拒绝", async () => {
  await assert.rejects(
    expectRejects(Promise.reject(new Error("RPC unavailable")), "Unauthorized"),
    /拒绝原因不符.*RPC unavailable/,
  );
  await assert.rejects(
    expectRejects(
      Promise.reject(new Error("Error Code: ConstraintMut; logs mention Unauthorized")),
      "Unauthorized",
    ),
    /实际 ConstraintMut/,
  );
});

test("空错误断言被拒绝", async () => {
  await assert.rejects(expectRejects(Promise.resolve(), ""), /必须指定预期错误/);
});
