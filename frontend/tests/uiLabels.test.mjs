import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsImport } from "tsx/esm/api";
import { POOL_STATUS_LABEL } from "../src/lib/poolStatus.ts";
import { EVENT_LABELS } from "../src/lib/eventLabels.ts";

test("四种链上状态保留原始枚举与颜色，界面显示统一中文", async () => {
  const { StatusBadge } = await tsImport("../src/components/ui/Badge.tsx", import.meta.url);
  const cases = [
    ["Active", "运行中", "text-success"],
    ["Paused", "已暂停", "text-warning"],
    ["Rewards Exhausted", "奖励耗尽", "text-foreground"],
    ["Closing", "关闭中", "text-destructive"],
  ];
  for (const [status, label, color] of cases) {
    assert.equal(POOL_STATUS_LABEL[status], label);
    const html = renderToStaticMarkup(React.createElement(StatusBadge, { status }));
    assert.ok(html.includes(label));
    assert.ok(html.includes(color));
    assert.ok(!html.includes(`>${status}<`));
  }
});

test("交易记录与通知共用中文事件文案", () => {
  assert.equal(EVENT_LABELS.stake, "质押");
  assert.equal(EVENT_LABELS.claim, "领取奖励");
  assert.equal(EVENT_LABELS.poolPaused, "质押池已暂停");
  assert.equal(EVENT_LABELS.poolClosing, "质押池关闭中");
});
