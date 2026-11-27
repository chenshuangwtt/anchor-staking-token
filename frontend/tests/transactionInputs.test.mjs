import test from "node:test";
import assert from "node:assert/strict";
import BN from "bn.js";
import { parseTokenAmountRaw, parseRawU64, parseBoundedInteger } from "../src/lib/transactionInputs.ts";

test("Token 金额按对应 Mint 精度转换，不经过 Number", () => {
  for (const [input, decimals, expected] of [
    ["1", 6, "1000000"],
    ["1.23", 6, "1230000"],
    ["0.000001", 6, "1"],
    [" 1.23 ", 6, "1230000"],
    ["1", 0, "1"],
    ["1.234567891", 9, "1234567891"],
    ["9007199254.740993", 6, "9007199254740993"],
  ]) {
    const raw = parseTokenAmountRaw(input, decimals);
    assert.equal(raw, expected);
    assert.equal(new BN(raw).toString(), expected);
  }
});

test("Token 金额拒绝超精度、非法格式、零和 u64 越界", () => {
  for (const value of ["0.0000001", "1.2345678", "-1", "1e3", "abc", "1.2.3", "", " ", "NaN", "Infinity", "0", "0.000000"]) {
    assert.throws(() => parseTokenAmountRaw(value, 6), Error, value);
  }
  assert.throws(() => parseTokenAmountRaw("0.1", 0), /0 位小数/);
  assert.equal(parseTokenAmountRaw("0", 6, true), "0");
  assert.equal(parseTokenAmountRaw("18446744073709551615", 0), "18446744073709551615");
  assert.throws(() => parseTokenAmountRaw("18446744073709551616", 0), /u64/);
  assert.throws(() => parseTokenAmountRaw("1", -1), /decimals/);
});

test("Raw Reward Rate 不乘 Token decimals；0 合法，u64 边界精确", () => {
  assert.equal(parseRawU64("0"), "0");
  assert.equal(parseRawU64("0001"), "1");
  assert.equal(parseRawU64("9007199254740993"), "9007199254740993");
  assert.equal(parseRawU64("18446744073709551615"), "18446744073709551615");
  assert.throws(() => parseRawU64("18446744073709551616"), /u64/);
  for (const value of ["1.5", "-1", "1e3", "NaN", "Infinity", "", "  "]) {
    assert.throws(() => parseRawU64(value), Error, value);
  }
  assert.throws(() => parseRawU64("0", false), /大于 0/);
});

test("锁仓秒数与 Mint decimals 使用独立的有界整数规则", () => {
  assert.equal(parseBoundedInteger("0", 0, 9), 0);
  assert.equal(parseBoundedInteger("9", 0, 9), 9);
  assert.equal(parseBoundedInteger("31536000", 0, 31536000), 31536000);
  assert.throws(() => parseBoundedInteger("31536001", 0, 31536000), /0 至 31536000/);
  assert.throws(() => parseBoundedInteger("1.5", 0, 9), /整数/);
});
