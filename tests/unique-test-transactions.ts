import { randomInt } from "node:crypto";
import type { AnchorProvider } from "@coral-xyz/anchor";
import { ComputeBudgetProgram, Transaction } from "@solana/web3.js";

/** 测试链可能在同一 blockhash 内记录失败交易；为每次发送生成不同消息。 */
export function installUniqueTestTransactions(provider: AnchorProvider): void {
  const sendAndConfirm = provider.sendAndConfirm.bind(provider);
  let microLamports = BigInt(randomInt(1, 10_000));
  provider.sendAndConfirm = (transaction, signers, options) => {
    if (!(transaction instanceof Transaction)) {
      throw new Error("测试唯一签名辅助函数仅支持 Anchor 当前使用的 legacy Transaction");
    }
    transaction.instructions.unshift(
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: microLamports++ }),
    );
    return sendAndConfirm(transaction, signers, options);
  };
}
