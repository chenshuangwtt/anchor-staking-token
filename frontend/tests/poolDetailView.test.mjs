import test from "node:test";
import assert from "node:assert/strict";
import { poolStatusNote } from "../src/lib/poolDetailView.ts";

test("四种池状态提示保留历史奖励与本金退出路径", () => {
  assert.equal(poolStatusNote("Active"), null);
  for (const status of ["Paused", "Rewards Exhausted", "Closing"]) {
    const note = poolStatusNote(status);
    assert.match(note, /奖励/);
    assert.match(note, /本金/);
  }
  assert.match(poolStatusNote("Closing"), /清理用户账户/);
  assert.match(poolStatusNote("Rewards Exhausted", true), /待链上结算/);
});
