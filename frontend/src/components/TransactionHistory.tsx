import { useTransactionHistory } from "../hooks/useTransactionHistory";
import { useNetwork } from "../hooks/useNetwork";
import { shortenSignature, formatTimestamp, formatAmount } from "../lib/format";
import { getExplorerTxUrl } from "../lib/network";
import type { NetworkType } from "../lib/network";
import { mergeHistoryPages, type HistoryPage } from "../lib/transactionHistory";
import type { TransactionRecord, EventType } from "../types";
import { EVENT_LABELS } from "../lib/eventLabels";
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { Button } from "./ui/Button";
import CopyAddress from "./CopyAddress";

function displayHistoryTime(blockTime: number | null, network: NetworkType): string {
  if (blockTime == null) return "—";
  // Localnet RPC 的时间可能是模拟链时间，不能标成真实操作日期。
  return network === "localnet" ? "模拟时间" : formatTimestamp(blockTime);
}

export function getClaimRewardMint(record: TransactionRecord): PublicKey | null {
  if (record.eventType !== "claim") return null;
  const parse = (value: unknown): PublicKey | null => {
    if (!(value instanceof PublicKey) && typeof value !== "string") return null;
    try {
      const mint = value instanceof PublicKey ? value : new PublicKey(value);
      return typeof value === "string" && mint.toBase58() !== value ? null : mint;
    } catch {
      return null;
    }
  };
  const camel = record.eventData.rewardMint;
  const snake = record.eventData.reward_mint;
  if (camel != null && snake != null) {
    const first = parse(camel);
    const second = parse(snake);
    return first && second && first.equals(second) ? first : null;
  }
  return parse(camel ?? snake);
}

const EVENT_COLORS: Record<EventType, string> = {
  stake: "bg-green-100 text-green-700",
  unstake: "bg-yellow-100 text-yellow-700",
  claim: "bg-blue-100 text-blue-700",
  emergencyWithdraw: "bg-red-100 text-red-700",
  fundRewardVault: "bg-purple-100 text-purple-700",
  rewardRateUpdated: "bg-gray-100 text-gray-600",
  poolPaused: "bg-red-100 text-red-700",
  poolUnpaused: "bg-green-100 text-green-700",
  adminTransferProposed: "bg-gray-100 text-gray-600",
  adminTransferred: "bg-gray-100 text-gray-600",
  poolClosed: "bg-red-100 text-red-700",
  poolClosing: "bg-red-100 text-red-700",
  userRewardEntryClosed: "bg-gray-100 text-gray-700",
  userStakeClosed: "bg-gray-100 text-gray-700",
  rewardWithdrawn: "bg-yellow-100 text-yellow-700",
  poolInitialized: "bg-green-100 text-green-700",
  rewardAdded: "bg-purple-100 text-purple-700",
  rewardRemoved: "bg-red-100 text-red-700",
};

export default function TransactionHistory({ poolPubkey }: { poolPubkey: PublicKey }) {
  const history = useTransactionHistory(poolPubkey);
  const { network } = useNetwork();
  return <TransactionHistoryView {...history} network={network} />;
}

export function TransactionHistoryView({
  pages,
  isLoading,
  isValidating,
  hasMore,
  loadMore,
  error,
  network,
}: {
  pages: readonly HistoryPage[];
  isLoading: boolean;
  isValidating: boolean;
  hasMore: boolean;
  loadMore: () => void;
  error?: Error;
  network: NetworkType;
}) {
  // 所有分页和刷新结果进入表格前统一排序、去重。
  const records = mergeHistoryPages(pages);

  if (isLoading && records.length === 0) {
    return <div role="status" className="py-5 text-sm text-muted-foreground">正在加载交易记录...</div>;
  }

  if (error && records.length === 0) {
    return (
      <div role="alert" className="py-5 text-sm text-destructive">
        交易记录加载失败：{String(error.message ?? error)}
      </div>
    );
  }

  if (records.length === 0 && !hasMore) {
    return <div className="py-5 text-sm text-muted-foreground">暂无交易记录</div>;
  }

  return (
    <section aria-label="交易历史" className="min-w-0 space-y-3 rounded-surface border border-border bg-surface p-4 shadow-surface sm:p-5">
      {error && (
        <div role="alert" className="text-sm text-destructive">
          历史查询失败，显示上次成功读取的数据：{String(error.message ?? error)}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">交易记录</h2>
      </div>
      {records.length === 0 ? (
        <div className="py-4 text-sm text-muted-foreground">当前页暂无质押事件</div>
      ) : (
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[42rem] text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th scope="col" className="whitespace-nowrap py-2 pr-4 font-medium">类型</th>
                <th scope="col" className="py-2 pr-4 font-medium">详情</th>
                <th scope="col" className="whitespace-nowrap py-2 pr-4 font-medium">时间</th>
                <th scope="col" className="whitespace-nowrap py-2 font-medium">交易</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r, i) => (
                <TransactionRow
                  key={`${r.signature}:${r.eventIndex ?? i}`}
                  record={r}
                  network={network}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hasMore && (
        <Button
          size="small"
          variant="ghost"
          onClick={loadMore}
          disabled={isValidating}
        >
          加载更多
        </Button>
      )}
    </section>
  );
}

function TransactionRow({ record, network }: { record: TransactionRecord; network: NetworkType }) {
  const explorerUrl = getExplorerTxUrl(record.signature, network);
  const claimMint = getClaimRewardMint(record);

  return (
    <tr className="border-b border-border hover:bg-secondary">
      <td className="whitespace-nowrap py-2.5 pr-4">
        <span
          className={`text-xs px-2 py-0.5 rounded-full font-medium ${
            EVENT_COLORS[record.eventType]
          }`}
        >
          {EVENT_LABELS[record.eventType]}
        </span>
      </td>
      <td className="min-w-48 py-2.5 pr-4 text-foreground">
        {formatEventDetails(record)}
        {record.eventType === "claim" && (
          <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <span>奖励 Mint：</span>
            {claimMint ? (
              <CopyAddress pubkey={claimMint} chars={6} />
            ) : (
              <span>无法识别</span>
            )}
          </div>
        )}
      </td>
      <td
        className="whitespace-nowrap py-2.5 pr-4 text-muted-foreground"
        title={
          network === "localnet" && record.blockTime != null
            ? `RPC ${record.blockTimeSource ?? "blockTime"}: ${record.blockTime}`
            : undefined
        }
      >
        {displayHistoryTime(record.blockTime, network)}
      </td>
      <td className="whitespace-nowrap py-2.5">
        <a
          href={explorerUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-control font-mono text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title={record.signature}
        >
          {shortenSignature(record.signature)}
        </a>
      </td>
    </tr>
  );
}

function formatEventDetails(record: TransactionRecord): string {
  const d = record.eventData;
  switch (record.eventType) {
    case "stake":
      return `数量：${formatAmount(new BN(d.amount?.toString() ?? "0"))}`;
    case "unstake":
      return `数量：${formatAmount(new BN(d.amount?.toString() ?? "0"))}`;
    case "claim":
      return `奖励：${formatAmount(new BN(d.amount?.toString() ?? "0"))}`;
    case "emergencyWithdraw":
      return `数量：${formatAmount(new BN(d.amount?.toString() ?? "0"))}`;
    case "fundRewardVault":
      return `数量：${formatAmount(new BN(d.amount?.toString() ?? "0"))}`;
    case "rewardWithdrawn":
      return `数量：${formatAmount(new BN(d.amount?.toString() ?? "0"))}`;
    case "rewardRateUpdated":
      return `${d.oldRewardRatePerSecond?.toString() ?? "?"} → ${d.newRewardRatePerSecond?.toString() ?? "?"}`;
    default:
      return "";
  }
}
