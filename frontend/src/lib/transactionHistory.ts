import type { Connection, PublicKey } from "@solana/web3.js";
import type { EventType, TransactionRecord } from "../types";

export const HISTORY_PAGE_SIZE = 20;
const PROGRAM_LOG_PREFIX = "Program data: ";

const EVENT_NAME_MAP: Record<string, EventType> = {
  stakeEvent: "stake",
  unstakeEvent: "unstake",
  claimEvent: "claim",
  emergencyWithdrawEvent: "emergencyWithdraw",
  rewardVaultFundedEvent: "fundRewardVault",
  rewardRateUpdatedEvent: "rewardRateUpdated",
  poolPausedEvent: "poolPaused",
  poolUnpausedEvent: "poolUnpaused",
  adminTransferProposedEvent: "adminTransferProposed",
  adminTransferredEvent: "adminTransferred",
  poolClosedEvent: "poolClosed",
  poolClosingEvent: "poolClosing",
  userRewardEntryClosedEvent: "userRewardEntryClosed",
  userStakeClosedEvent: "userStakeClosed",
  rewardWithdrawnEvent: "rewardWithdrawn",
  poolInitializedEvent: "poolInitialized",
  rewardAddedEvent: "rewardAdded",
  rewardRemovedEvent: "rewardRemoved",
};

export type HistoryPage = {
  records: TransactionRecord[];
  lastSignature?: string;
  hasMore: boolean;
};

type DecodedTransaction = {
  events: Array<Pick<TransactionRecord, "eventType" | "eventData" | "eventIndex">>;
  slot: number;
  blockTime: number | null;
  fee: number;
  success: boolean;
  transactionIndex?: number;
};

export type HistoryCache = {
  transactions: Map<string, DecodedTransaction>;
  blockTimes: Map<number, number | null>;
  blockOrders: Map<number, Map<string, number> | null>;
};

export function createHistoryCache(): HistoryCache {
  return { transactions: new Map(), blockTimes: new Map(), blockOrders: new Map() };
}

export function historyPageKey(
  endpoint: string,
  pool: string,
  index: number,
  previous?: HistoryPage | null,
): string | null {
  if (index > 0 && (!previous?.hasMore || !previous.lastSignature)) return null;
  return `staking:history:${endpoint}:${pool}:${index === 0 ? "latest" : previous!.lastSignature}`;
}

export async function fetchHistoryPage(
  connection: Pick<
    Connection,
    "getSignaturesForAddress" | "getParsedTransaction" | "getBlockTime" | "getBlockSignatures"
  >,
  pool: PublicKey,
  decodeEvent: (base64: string) => { name: string; data: Record<string, any> } | null,
  before?: string,
  cache: HistoryCache = createHistoryCache(),
): Promise<HistoryPage> {
  const signatures = await connection.getSignaturesForAddress(
    pool,
    { limit: HISTORY_PAGE_SIZE, before },
    "confirmed",
  );
  const records: TransactionRecord[] = [];

  for (const info of signatures) {
    let decoded = cache.transactions.get(info.signature);
    if (!decoded) {
      const tx = await connection.getParsedTransaction(info.signature, {
        maxSupportedTransactionVersion: 0,
      });
      if (!tx?.meta || !tx.meta.logMessages) {
        throw new Error(`交易 ${info.signature} 的链上日志暂不可用，请稍后刷新`);
      }
      const events: DecodedTransaction["events"] = [];
      tx.meta.logMessages.forEach((log, eventIndex) => {
        if (!log.startsWith(PROGRAM_LOG_PREFIX) || log === PROGRAM_LOG_PREFIX) return;
        let event;
        try {
          event = decodeEvent(log.slice(PROGRAM_LOG_PREFIX.length));
        } catch {
          return;
        }
        if (!event) return;
        const eventType = EVENT_NAME_MAP[event.name];
        if (!eventType || event.data.poolState?.toString() !== pool.toBase58()) return;
        events.push({ eventType, eventData: event.data, eventIndex });
      });
      decoded = {
        events,
        slot: tx.slot ?? info.slot,
        blockTime: tx.blockTime ?? null,
        fee: tx.meta.fee,
        success: !tx.meta.err,
        transactionIndex: (tx as typeof tx & { transactionIndex?: number }).transactionIndex,
      };
      cache.transactions.set(info.signature, decoded);
      if (cache.transactions.size > 200) {
        cache.transactions.delete(cache.transactions.keys().next().value!);
      }
    }

    if (decoded.events.length === 0) continue;

    const slot = decoded.slot;

    let blockTime = info.blockTime ?? decoded.blockTime;
    let blockTimeSource: TransactionRecord["blockTimeSource"] =
      info.blockTime != null ? "signature" : decoded.blockTime != null ? "transaction" : undefined;
    if (blockTime == null) {
      if (!cache.blockTimes.has(slot)) {
        let fallback: number | null = null;
        try {
          fallback = await connection.getBlockTime(slot);
        } catch {
          // 有些 Localnet 不提供区块时间；排序始终使用 slot。
        }
        cache.blockTimes.set(slot, fallback);
      }
      blockTime = cache.blockTimes.get(slot) ?? null;
      if (blockTime != null) blockTimeSource = "block";
    }
    let transactionIndex =
      (info as typeof info & { transactionIndex?: number }).transactionIndex ??
      decoded.transactionIndex;
    if (transactionIndex == null) {
      if (!cache.blockOrders.has(slot)) {
        let order: Map<string, number> | null = null;
        try {
          const block = await connection.getBlockSignatures(slot, "confirmed");
          order = new Map(block.signatures.map((signature, index) => [signature, index]));
        } catch {
          // 不支持 getBlock 的 RPC 仍可依照签名列表原有顺序展示同 slot 交易。
        }
        cache.blockOrders.set(slot, order);
      }
      transactionIndex = cache.blockOrders.get(slot)?.get(info.signature);
    }
    for (const event of decoded.events) {
      records.push({
        signature: info.signature,
        slot,
        blockTime,
        blockTimeSource,
        transactionIndex,
        ...event,
        fee: decoded.fee,
        success: decoded.success,
      });
    }
  }

  return {
    records,
    lastSignature: signatures[signatures.length - 1]?.signature,
    hasMore: signatures.length === HISTORY_PAGE_SIZE,
  };
}

export function mergeHistoryPages(pages: readonly HistoryPage[]): TransactionRecord[] {
  const unique = new Map<string, TransactionRecord>();
  for (const page of pages) {
    for (const record of page.records) {
      const key = `${record.signature}:${record.eventIndex ?? record.eventType}`;
      const previous = unique.get(key);
      if (!previous) unique.set(key, record);
      else if (previous.blockTime == null && record.blockTime != null) {
        unique.set(key, { ...previous, blockTime: record.blockTime });
      }
    }
  }
  return [...unique.values()]
    .map((record, order) => ({ record, order }))
    .sort((a, b) => {
      if (a.record.slot !== b.record.slot) return b.record.slot - a.record.slot;
      if (
        a.record.signature !== b.record.signature &&
        a.record.transactionIndex != null &&
        b.record.transactionIndex != null
      ) {
        return b.record.transactionIndex - a.record.transactionIndex;
      }
      if (a.record.signature === b.record.signature) {
        return (a.record.eventIndex ?? 0) - (b.record.eventIndex ?? 0);
      }
      return a.order - b.order;
    })
    .map(({ record }) => record);
}
