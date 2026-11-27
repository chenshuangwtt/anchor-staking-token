import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, SystemProgram, Transaction } from "@solana/web3.js";
import { installUniqueTestTransactions } from "./unique-test-transactions.ts";

test("相同指令和 blockhash 的两次发送仍得到不同签名", async () => {
  const signer = Keypair.generate();
  const signatures = [];
  const provider = {
    async sendAndConfirm(transaction) {
      transaction.feePayer = signer.publicKey;
      transaction.recentBlockhash = SystemProgram.programId.toBase58();
      transaction.sign(signer);
      signatures.push(transaction.signature.toString("hex"));
    },
  };
  installUniqueTestTransactions(provider);
  for (let i = 0; i < 2; i++) {
    await provider.sendAndConfirm(
      new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: signer.publicKey,
          toPubkey: signer.publicKey,
          lamports: 0,
        }),
      ),
    );
  }
  assert.equal(signatures.length, 2);
  assert.notEqual(signatures[0], signatures[1]);
});

test("底层发送错误不会被唯一签名辅助函数吞掉", async () => {
  const provider = {
    async sendAndConfirm() {
      throw new Error("This transaction has already been processed");
    },
  };
  installUniqueTestTransactions(provider);
  await assert.rejects(provider.sendAndConfirm(new Transaction()), /already been processed/);
});
