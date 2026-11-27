import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Program } from "@coral-xyz/anchor";
import {
  U64_MAX,
  assertIsolatedLocalRpc,
  assertP2AWritableAccounts,
  parseSetupPoolArgs,
  toRawAmount,
} from "../scripts/setup-pool-options.ts";

test("原始 IDL 的 Fund 与 Claim 可写账户通过检查，缺少权限时拒绝", () => {
  const idl = JSON.parse(readFileSync(new URL("../frontend/src/lib/idl.json", import.meta.url)));
  const program = new Program(idl, {});
  assert.equal(typeof assertP2AWritableAccounts, "function");
  assertP2AWritableAccounts(program.rawIdl.instructions);
  assert.throws(
    () => assertP2AWritableAccounts(program.idl.instructions),
    /缺少指令 fund_reward_vault/,
  );

  for (const instructionName of ["fund_reward_vault", "claim_reward"]) {
    const missingInstruction = structuredClone(program.rawIdl.instructions).filter(
      (item) => item.name !== instructionName,
    );
    assert.throws(
      () => assertP2AWritableAccounts(missingInstruction),
      new RegExp(`缺少指令 ${instructionName}`),
    );

    for (const accountName of ["pool_state", "reward_config"]) {
      const instructions = structuredClone(program.rawIdl.instructions);
      const instruction = instructions.find((item) => item.name === instructionName);
      const account = instruction.accounts.find((item) => item.name === accountName);
      account.writable = false;
      assert.throws(
        () => assertP2AWritableAccounts(instructions),
        new RegExp(`${instructionName}.*${accountName}.*必须可写`),
      );

      delete account.writable;
      assert.throws(
        () => assertP2AWritableAccounts(instructions),
        new RegExp(`${instructionName}.*${accountName}.*必须可写`),
      );

      instruction.accounts = instruction.accounts.filter((item) => item.name !== accountName);
      assert.throws(
        () => assertP2AWritableAccounts(instructions),
        new RegExp(`${instructionName}.*缺少账户 ${accountName}`),
      );
    }
  }
});

test("建池必须显式指定本机 8899 RPC，拒绝其他地址", () => {
  assert.throws(() => assertIsolatedLocalRpc(undefined), /显式设置/);
  assert.equal(assertIsolatedLocalRpc("http://127.0.0.1:8899"), "http://127.0.0.1:8899/");
  assert.equal(assertIsolatedLocalRpc("http://localhost:8899"), "http://localhost:8899/");
  assert.throws(() => assertIsolatedLocalRpc("http://127.0.0.1:8898"), /8899/);
  assert.throws(() => assertIsolatedLocalRpc("http://127.0.0.1:9900"), /8899/);
  assert.throws(() => assertIsolatedLocalRpc("http://192.168.1.2:8899"), /本机/);
  assert.throws(() => assertIsolatedLocalRpc("http://[::1]:8899"), /本机/);
  assert.throws(() => assertIsolatedLocalRpc("https://api.devnet.solana.com"), /本机/);
  assert.throws(() => assertIsolatedLocalRpc("https://api.mainnet-beta.solana.com"), /本机/);
  assert.throws(() => assertIsolatedLocalRpc("https://127.0.0.1:8899"), /8899/);
  assert.throws(() => assertIsolatedLocalRpc("http://user:pass@127.0.0.1:8899"), /8899/);
  assert.throws(() => assertIsolatedLocalRpc("http://127.0.0.1:8899/other"), /8899/);
});

test("Token 原始数量和 Reward Rate 不经过 Number 精度损失", () => {
  assert.equal(toRawAmount("0.000001", 6, "token"), 1n);
  assert.equal(toRawAmount("1.25", 6, "token"), 1_250_000n);
  assert.equal(parseSetupPoolArgs(["--rate", U64_MAX.toString()]).rate, U64_MAX);
  assert.throws(() => parseSetupPoolArgs(["--rate", (U64_MAX + 1n).toString()]), /u64/);
  assert.throws(() => parseSetupPoolArgs(["--rate", "1.5"]), /整数/);
  assert.throws(() => parseSetupPoolArgs(["--rate", "-1"]), /整数/);
  assert.throws(() => toRawAmount("0.0000001", 6, "token"), /精度/);
});

test("错误参数在建 Mint 前被拒绝", () => {
  assert.throws(() => parseSetupPoolArgs(["--fund", "0"]), /非零奖励预算/);
  assert.throws(() => parseSetupPoolArgs(["--decimals", "10"]), /0 到 9/);
  assert.throws(() => parseSetupPoolArgs(["--lock", "31536001"]), /365 天/);
  assert.throws(() => parseSetupPoolArgs(["--unknown"]), /未知参数/);
  assert.equal(parseSetupPoolArgs(["--no-stake"]).noStake, true);
  assert.equal(parseSetupPoolArgs(["--rate", "0", "--fund", "0"]).fund, "0");
});
