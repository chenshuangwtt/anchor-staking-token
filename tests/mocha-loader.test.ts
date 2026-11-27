import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { Program } from "@coral-xyz/anchor";
import { readP2BAccountSizes } from "./integration-preflight";

describe("tsx + Mocha 测试入口", () => {
  it("可加载测试辅助函数并按转换后的账户名计算长度", () => {
    const rawIdl = JSON.parse(readFileSync("target/idl/anchor_staking_token.json", "utf8"));
    const program = new Program(rawIdl, {} as any);
    assert.deepEqual(readP2BAccountSizes(program.coder.accounts), {
      PoolState: 193,
      RewardConfig: 225,
      UserStake: 125,
      UserRewardEntry: 105,
    });
  });
});
