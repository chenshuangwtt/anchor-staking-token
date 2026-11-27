import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "vite";
import { Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom" });
after(() => vite.close());
const { submitClaimReward } = await vite.ssrLoadModule("/src/lib/claimRewardTransaction.ts");
const idl = JSON.parse(readFileSync(new URL("../src/lib/idl.json", import.meta.url), "utf8"));
const programId = new PublicKey(idl.address);
const key = (byte) => new PublicKey(new Uint8Array(32).fill(byte));
const poolPubkey = key(1);
const user = Keypair.fromSeed(new Uint8Array(32).fill(2)).publicKey;

function reward(byte) {
  const rewardMint = key(byte);
  const [pubkey] = PublicKey.findProgramAddressSync(
    [Buffer.from("reward_config"), poolPubkey.toBuffer(), rewardMint.toBuffer()],
    programId,
  );
  return { pool: poolPubkey, pubkey, rewardMint, rewardVault: key(byte + 20) };
}

const b = reward(3);
const c = reward(4);

function userEntry(config) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("user_reward"), user.toBuffer(), config.pubkey.toBuffer()],
    programId,
  )[0];
}

function fixture({ existing = [], reject, lookupError } = {}) {
  const calls = { lookups: [], initAccounts: [], initRemaining: [], claimAccounts: [], remaining: [], preInstructions: [], rpcCount: 0 };
  const initIx = new TransactionInstruction({ programId, keys: [], data: Buffer.from("init") });
  const connection = {
    getAccountInfo: async (address) => {
      calls.lookups.push(address.toBase58());
      if (lookupError) throw lookupError;
      return existing.some((entry) => entry.equals(address)) ? { data: Buffer.alloc(0) } : null;
    },
  };
  const program = {
    methods: {
      initUserReward: () => ({
        accounts: (accounts) => ({
          remainingAccounts: (remaining) => ({
            instruction: async () => {
              calls.initAccounts.push(accounts);
              calls.initRemaining.push(remaining);
              return initIx;
            },
          }),
        }),
      }),
      claimReward: () => ({
        accounts: (accounts) => {
          calls.claimAccounts.push(accounts);
          return {
            remainingAccounts: (remaining) => {
              calls.remaining = remaining;
              return {
                preInstructions: (instructions) => {
                  calls.preInstructions = instructions;
                  return { rpc: async () => {
                    calls.rpcCount++;
                    if (reject) throw reject;
                    return "confirmed-signature";
                  } };
                },
              };
            },
          };
        },
      }),
    },
  };
  const submit = (target, others = []) => submitClaimReward({
    program, connection, poolPubkey, user, rewardConfig: target,
    remainingAccounts: others.map((config) => ({ pubkey: config.pubkey, isWritable: true, isSigner: false })),
  });
  return { calls, submit, initIx };
}

test("旧 B 仓位首次领取新增 C：初始化条目、ATA、Claim 原子组装且 B 独立传入", async () => {
  const { calls, submit, initIx } = fixture({ existing: [userEntry(b)] });
  assert.equal(await submit(c, [b]), "confirmed-signature");
  assert.equal(calls.rpcCount, 1);
  assert.equal(calls.initAccounts.length, 1);
  assert.ok(calls.initAccounts[0].userRewardEntry.equals(userEntry(c)));
  assert.ok(calls.initAccounts[0].rewardConfig.equals(c.pubkey));
  const [expectedStake] = PublicKey.findProgramAddressSync(
    [Buffer.from("user_stake"), poolPubkey.toBuffer(), user.toBuffer()], programId,
  );
  assert.equal(calls.initRemaining[0].length, 1);
  assert.ok(calls.initRemaining[0][0].pubkey.equals(expectedStake));
  assert.equal(calls.initRemaining[0][0].isWritable, false);
  assert.equal(calls.initRemaining[0][0].isSigner, false);
  assert.ok(calls.claimAccounts[0].userRewardEntry.equals(userEntry(c)));
  assert.ok(calls.claimAccounts[0].rewardConfig.equals(c.pubkey));
  assert.ok(calls.remaining[0].pubkey.equals(b.pubkey));
  assert.equal(calls.preInstructions.length, 2);
  assert.equal(calls.preInstructions[0], initIx);
  assert.ok(calls.claimAccounts[0].userRewardTokenAccount.equals(getAssociatedTokenAddressSync(c.rewardMint, user)));
});

test("已初始化 C 再次 Claim 不重复创建；B Claim 使用自身条目和金库", async () => {
  const cAta = getAssociatedTokenAddressSync(c.rewardMint, user);
  const { calls, submit } = fixture({ existing: [userEntry(b), userEntry(c), cAta, getAssociatedTokenAddressSync(b.rewardMint, user)] });
  assert.equal(await submit(c, [b]), "confirmed-signature");
  assert.equal(await submit(b, [c]), "confirmed-signature");
  assert.equal(calls.initAccounts.length, 0);
  assert.equal(calls.preInstructions.length, 0);
  assert.equal(calls.rpcCount, 2);
  assert.ok(calls.claimAccounts[1].userRewardEntry.equals(userEntry(b)));
  assert.ok(calls.claimAccounts[1].rewardVault.equals(b.rewardVault));
  assert.ok(calls.remaining[0].pubkey.equals(c.pubkey));
});

test("错误 RewardConfig PDA 或跨池配置在发送前拒绝", async () => {
  const { calls, submit } = fixture();
  await assert.rejects(submit({ ...c, pubkey: key(9) }), /PDA/);
  await assert.rejects(submit({ ...c, pool: key(8) }), /PDA/);
  assert.equal(calls.rpcCount, 0);
  assert.equal(calls.initAccounts.length, 0);
});

test("Claim 失败、钱包拒签和 RPC 查询失败不产生独立初始化交易或成功签名", async () => {
  for (const error of [new Error("NoRewardsToClaim"), new Error("User rejected the request")]) {
    const { calls, submit } = fixture({ reject: error });
    await assert.rejects(submit(c, [b]), (actual) => actual === error);
    assert.equal(calls.rpcCount, 1);
    assert.equal(calls.initAccounts.length, 1);
  }
  const { calls, submit } = fixture({ lookupError: new Error("RPC unavailable") });
  await assert.rejects(submit(c, [b]), /RPC unavailable/);
  assert.equal(calls.rpcCount, 0);
});

test("Paused、RewardsExhausted、Closing 的既有条目仍构造普通 Claim；缺失条目时错误不被吞掉", async () => {
  for (const status of ["Paused", "RewardsExhausted", "Closing"]) {
    const { calls, submit } = fixture({ existing: [userEntry(c), getAssociatedTokenAddressSync(c.rewardMint, user)] });
    assert.equal(await submit(c, [b]), "confirmed-signature", status);
    assert.equal(calls.initAccounts.length, 0, status);
  }
  const { calls, submit } = fixture({ reject: new Error("InvalidUserStake") });
  await assert.rejects(submit(c, [b]), /InvalidUserStake/);
  assert.equal(calls.initAccounts.length, 1);
  assert.equal(calls.rpcCount, 1);
});
