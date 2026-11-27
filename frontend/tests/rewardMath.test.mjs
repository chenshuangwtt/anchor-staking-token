import test from "node:test";
import assert from "node:assert/strict";
import { parseRewardRate, estimateRewardRaw, formatRawTokenAmount } from "../src/lib/rewardMath.ts";
import { computeApr } from "../src/lib/format.ts";

test("奖励率接受 0、1、较大整数和 u64 上限", () => {
  for (const value of ["0", "1", "9007199254740993", "18446744073709551615"]) {
    assert.equal(parseRewardRate(value), value);
  }
  for (const value of ["-1", "1.5", "NaN", "", "18446744073709551616"]) {
    assert.equal(parseRewardRate(value), null);
  }
  assert.equal(parseRewardRate("0001"), "1");
});

test("单用户独占池子，6 位奖励精度", () => {
  assert.equal(formatRawTokenAmount(estimateRewardRaw(1n, 10000n, 10000n, 3600n), 6), "0.0036");
  assert.equal(formatRawTokenAmount(estimateRewardRaw(1n, 10000n, 10000n, 86400n), 6), "0.0864");
  assert.equal(estimateRewardRaw(0n, 10000n, 10000n, 3600n), 0n);
});

test("多用户按有效 Boost 份额分配，且整数向下取整", () => {
  assert.equal(estimateRewardRaw(3n, 1n, 4n, 3600n), 2700n);
  assert.equal(estimateRewardRaw(1n, 1n, 3n, 1n), 0n);
  assert.equal(estimateRewardRaw(1n, 2n, 3n, 1n), 0n);
});

test("零份额或缺失有效份额不能给出预测", () => {
  assert.equal(estimateRewardRaw(1n, 1n, 0n, 3600n), null);
  assert.equal(estimateRewardRaw(1n, null, 100n, 3600n), null);
  assert.equal(estimateRewardRaw(1n, 101n, 100n, 3600n), null);
});

test("大整数预测不经过 Number；APR 区分两种 mint 精度", () => {
  assert.equal(estimateRewardRaw(9007199254740993n, 1n, 1n, 1n), 9007199254740993n);
  assert.equal(computeApr(1, 10000, 6, { stakingDecimals: 6, sameMint: true }), "315,360%");
  assert.equal(computeApr(1, 10000, 9, { stakingDecimals: 6, sameMint: true }), "315.36%");
  assert.equal(computeApr(1, 10000, 6, { stakingDecimals: 6, sameMint: false }), "N/A");
  assert.equal(
    computeApr(1, 10000, 6, {
      stakingDecimals: 6,
      sameMint: false,
      rewardPrice: 2,
      stakingPrice: 1,
    }),
    "630,720%",
  );
});
