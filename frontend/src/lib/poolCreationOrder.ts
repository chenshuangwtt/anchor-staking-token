import type { Connection, PublicKey } from "@solana/web3.js";
import type { PoolInfo } from "../types";

const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const MAX_CANDIDATES = 20;
const EVENT_PREFIX = "Program data: ";

type CreationConnection = Pick<Connection, "getSignaturesForAddress" | "getParsedTransaction">;
type DecodeEvent = (base64: string) => { name: string; data: Record<string, any> } | null;

export type CreationSlotCache = Map<string, Promise<number | null>>;
export const creationSlotCache: CreationSlotCache = new Map();

/** 只接受初始化事件对应的交易 Slot，不把第一条可见签名猜作创建交易。 */
export async function findPoolCreationSlot(
  connection: CreationConnection,
  pool: PublicKey,
  decodeEvent: DecodeEvent,
): Promise<number | null> {
  const signatures: Awaited<ReturnType<CreationConnection["getSignaturesForAddress"]>> = [];
  let before: string | undefined;
  let reachedOldest = false;

  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await connection.getSignaturesForAddress(
      pool,
      { limit: PAGE_SIZE, before },
      "confirmed",
    );
    if (batch.length === 0) {
      reachedOldest = true;
      break;
    }
    signatures.push(...batch);
    const next = batch[batch.length - 1].signature;
    if (next === before) return null;
    before = next;
  }
  if (!reachedOldest) return null;

  let checked = 0;
  for (const info of signatures.reverse()) {
    if (info.err) continue;
    if (checked++ >= MAX_CANDIDATES) return null;
    let tx: Awaited<ReturnType<CreationConnection["getParsedTransaction"]>>;
    try {
      tx = await connection.getParsedTransaction(info.signature, {
        maxSupportedTransactionVersion: 0,
      });
    } catch {
      continue;
    }
    if (!tx?.meta || tx.meta.err || !tx.meta.logMessages) continue;
    const initialized = tx.meta.logMessages.some((log) => {
      if (!log.startsWith(EVENT_PREFIX)) return false;
      try {
        const event = decodeEvent(log.slice(EVENT_PREFIX.length));
        const name = event?.name.replace(/_/g, "").toLowerCase();
        const owner = event?.data.poolState ?? event?.data.pool_state;
        return name === "poolinitializedevent" && owner?.toString() === pool.toBase58();
      } catch {
        return false;
      }
    });
    if (initialized && Number.isSafeInteger(tx.slot) && tx.slot >= 0) return tx.slot;
  }
  return null;
}

/** 已确认的 Slot 跨 SWR 轮询复用；未知顺序也在本次会话中保持稳定。 */
export function cachedPoolCreationSlot(
  connection: CreationConnection,
  endpoint: string,
  programId: PublicKey,
  pool: PublicKey,
  decodeEvent: DecodeEvent,
  cache: CreationSlotCache = creationSlotCache,
): Promise<number | null> {
  const key = `${endpoint}:${programId.toBase58()}:${pool.toBase58()}`;
  let pending = cache.get(key);
  if (!pending) {
    pending = findPoolCreationSlot(connection, pool, decodeEvent).catch((error) => {
      console.warn(`池子 ${pool.toBase58()} 的创建 Slot 暂不可用`, error);
      return null;
    });
    cache.set(key, pending);
  }
  return pending;
}

/** 不能确认 Slot 的池子只按地址稳定排列；地址不是创建时间。 */
export function sortPoolsByCreation<T extends Pick<PoolInfo, "pubkey" | "createdSlot">>(pools: readonly T[]): T[] {
  return [...pools].sort((left, right) => {
    const leftSlot = left.createdSlot;
    const rightSlot = right.createdSlot;
    if (leftSlot != null && rightSlot != null && leftSlot !== rightSlot) {
      return rightSlot - leftSlot;
    }
    if (leftSlot != null && rightSlot == null) return -1;
    if (leftSlot == null && rightSlot != null) return 1;
    const leftKey = left.pubkey.toBase58();
    const rightKey = right.pubkey.toBase58();
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
}
