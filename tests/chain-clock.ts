import type { AnchorProvider } from "@coral-xyz/anchor";
import { SYSVAR_CLOCK_PUBKEY, SystemProgram, Transaction, type Connection } from "@solana/web3.js";

/** Solana Clock 的 unix_timestamp 位于标准 sysvar 数据的第 32 字节。 */
export function clockUnixTimestamp(data: Buffer): bigint {
  if (data.length < 40) throw new Error(`Clock Sysvar 长度不足：${data.length}`);
  return data.readBigInt64LE(32);
}

/** 仅以链上 Clock 为判据；零额自转账促使 Surfpool 产生新 slot。 */
export async function waitForChainSecond(
  connection: Pick<Connection, "getAccountInfo">,
  provider: Pick<AnchorProvider, "wallet" | "sendAndConfirm">,
  after: bigint,
  maxAttempts = 40,
  pollIntervalMs = 250,
): Promise<bigint> {
  let latest = after;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const account = await connection.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
    if (!account) throw new Error("无法读取链上 Clock Sysvar");
    latest = clockUnixTimestamp(account.data);
    if (latest > after) return latest;

    await provider.sendAndConfirm(
      new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: provider.wallet.publicKey,
          toPubkey: provider.wallet.publicKey,
          lamports: 0,
        }),
      ),
    );
    if (pollIntervalMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }
  throw new Error(`链上 Clock.unix_timestamp 未推进：起始 ${after}，最终 ${latest}`);
}
