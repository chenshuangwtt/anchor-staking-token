import { Link } from "react-router-dom";
import { displayRewardApr, displayTokenAmount, displayVaultBalance } from "../lib/poolCardView";
import { usePrices } from "../hooks/usePrices";
import CopyAddress from "./CopyAddress";
import type { PoolInfo } from "../types";
import type { PoolListSummary } from "../lib/poolQueries";
import { getPoolStatus, getRecordedPoolStatus } from "../lib/poolStatus";
import { StatusBadge } from "./ui/Badge";
import { poolDetailPath } from "../lib/navigation";

export default function PoolCard({ pool, details }: { pool: PoolListSummary; details?: PoolInfo }) {
  const currentPool = details ? { ...details, ...pool } : null;
  const { status, projected } = currentPool
    ? getPoolStatus(currentPool)
    : { status: getRecordedPoolStatus(pool), projected: false };
  const rewardMints = details?.rewards.map((reward) => reward.rewardMint.toBase58()) ?? [];
  const { data: prices } = usePrices([pool.stakingMint.toBase58(), ...rewardMints]);

  return (
    <article className="flex min-w-0 self-start flex-col rounded-surface border border-border bg-surface p-4 shadow-surface sm:p-5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-muted-foreground">池子地址</div>
          <CopyAddress pubkey={pool.pubkey} chars={8} className="mt-1 text-sm font-semibold text-foreground" />
        </div>
        <StatusBadge status={status} projected={projected} className="max-w-full whitespace-normal text-right" />
      </div>

      <div className="mt-3 min-w-0">
        <div className="text-xs text-muted-foreground">质押代币 Mint</div>
        <CopyAddress pubkey={pool.stakingMint} chars={6} className="mt-0.5 text-xs text-foreground" />
      </div>

      <div className="mt-4">
        <div className="text-xs text-muted-foreground">总质押量</div>
        <div className="mt-0.5 break-all text-xl font-semibold tabular-nums text-foreground">
          {details ? displayTokenAmount(pool.totalStaked, details.stakingDecimals) : "—"}
          <span className="ml-1 text-xs font-normal text-muted-foreground">质押代币</span>
        </div>
      </div>

      <div className="mt-4 min-w-0 border-t border-border pt-3">
        <div className="text-xs font-medium text-muted-foreground">
          奖励代币 <span className="tabular-nums">({pool.rewardCount})</span>
        </div>
        <div className="mt-1 divide-y divide-border">
        {!details && Array.from({ length: Math.min(pool.rewardCount, 2) }, (_, index) => (
          <div key={index} role="status" className="flex min-h-20 items-center py-2 text-xs text-muted-foreground">
            正在读取奖励数据...
          </div>
        ))}
        {details?.rewards.slice(0, 2).map((reward) => {
          const apr = displayRewardApr(currentPool!, reward, status, prices);
          const vault = displayVaultBalance(reward.vaultBalance, reward.decimals);

          return (
            <div key={reward.pubkey.toBase58()} className="min-w-0 py-2">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <CopyAddress pubkey={reward.rewardMint} chars={4} className="min-w-0 text-xs font-medium text-foreground" />
                <div className="min-w-0 text-right text-xs text-muted-foreground">
                  理论年化收益率 <span className="break-all font-medium tabular-nums text-foreground">{apr}</span>
                </div>
              </div>
              <dl className="mt-1 grid grid-cols-3 gap-x-2 text-xs">
                <div className="min-w-0">
                  <dt className="text-muted-foreground">可用预算</dt>
                  <dd className="break-all font-medium tabular-nums text-foreground">{displayTokenAmount(reward.freeBudget, reward.decimals)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">已预留奖励</dt>
                  <dd className="break-all font-medium tabular-nums text-foreground">{displayTokenAmount(reward.reservedUnclaimed, reward.decimals)}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">金库余额</dt>
                  <dd className="break-all font-medium tabular-nums text-foreground">{vault}</dd>
                </div>
              </dl>
            </div>
          );
        })}
        </div>
        {pool.rewardCount > 2 && (
          <Link to={poolDetailPath(pool.pubkey)} className="mt-1 inline-block text-xs text-primary hover:underline">
            另有 {pool.rewardCount - 2} 种奖励，查看详情
          </Link>
        )}
        {pool.rewardCount === 0 && <p className="text-xs text-muted-foreground">尚无奖励配置</p>}
        {pool.rewardCount > 0 && (
          <p className="mt-2 text-xs leading-4 text-muted-foreground">理论年化收益率仅供估算；测试资产可能按 $1 假设，不代表实际收益。</p>
        )}
      </div>

      <div className="pt-3">
        {(pool.minStakeDuration.gtn(0) || pool.maxBoostBps > 10000) && (
          <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {pool.minStakeDuration.gtn(0) && <span>最低锁仓期 {displayTokenAmount(pool.minStakeDuration, 0)} 秒</span>}
            {pool.maxBoostBps > 10000 && <span>最高 Boost {(pool.maxBoostBps / 10000).toFixed(1)}x</span>}
          </div>
        )}
        <div className="flex min-w-0 items-center justify-between gap-2 border-t border-border pt-3">
          {pool.createdSlot != null && (
            <span className="min-w-0 text-xs text-muted-foreground">
              创建于 Slot {pool.createdSlot.toLocaleString()}
            </span>
          )}
          <Link
            to={poolDetailPath(pool.pubkey)}
            className="ml-auto inline-flex h-9 shrink-0 items-center rounded-control px-2 text-sm font-medium text-primary transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label={`查看池子 ${pool.pubkey.toBase58()} 详情`}
          >
            查看详情 <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>
    </article>
  );
}
