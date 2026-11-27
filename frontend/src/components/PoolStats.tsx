import { formatDuration } from "../lib/format";
import { displayRewardApr, displayTokenAmount, displayVaultBalance } from "../lib/poolCardView";
import type { PoolInfo } from "../types";
import { getPoolStatus } from "../lib/poolStatus";
import CopyAddress from "./CopyAddress";

export default function PoolStats({
  pool,
  stakingVaultBalance,
  stakingPrice,
  rewardPrices,
}: {
  pool: PoolInfo;
  stakingVaultBalance: number;
  stakingPrice?: number | null;
  rewardPrices?: Map<string, number | null>;
}) {
  const { status } = getPoolStatus(pool);
  const prices = new Map(rewardPrices);
  prices.set(pool.stakingMint.toBase58(), stakingPrice ?? null);
  const lockSeconds = Number(pool.minStakeDuration.toString());
  const minLock = Number.isSafeInteger(lockSeconds)
    ? (lockSeconds > 0 ? formatDuration(lockSeconds) : "无")
    : `${pool.minStakeDuration.toString()}s`;

  return (
    <section aria-label="池子概览" className="space-y-5">
      <dl className="grid grid-cols-1 gap-y-4 rounded-surface border border-border bg-surface px-5 py-4 shadow-surface sm:grid-cols-3 sm:gap-y-0">
        <div className="min-w-0 sm:pr-4">
          <dt className="text-xs text-muted-foreground">总质押量</dt>
          <dd className="mt-1 break-all text-lg font-semibold tabular-nums text-foreground">
            {displayTokenAmount(pool.totalStaked, pool.stakingDecimals)}
          </dd>
        </div>
        <div className="min-w-0 sm:border-l sm:border-border sm:px-4">
          <dt className="text-xs text-muted-foreground">质押金库</dt>
          <dd className="mt-1 break-all text-lg font-semibold tabular-nums text-foreground">
            {displayVaultBalance(stakingVaultBalance, pool.stakingDecimals)}
          </dd>
        </div>
        <div className="min-w-0 sm:border-l sm:border-border sm:pl-4">
          <dt className="text-xs text-muted-foreground">最低锁仓期</dt>
          <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">{minLock}</dd>
        </div>
      </dl>

      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">奖励代币 <span className="font-normal text-muted-foreground">({pool.rewards.length})</span></h2>
          {pool.maxBoostBps > 10000 && (
            <span className="text-xs text-muted-foreground">最高 Boost {(pool.maxBoostBps / 10000).toFixed(1)}x</span>
          )}
        </div>
        <div className="divide-y divide-border rounded-surface border border-border bg-surface">
          {pool.rewards.length === 0 && <p className="px-4 py-5 text-sm text-muted-foreground">暂无奖励配置</p>}
          {pool.rewards.map((reward) => (
            <div key={reward.pubkey.toBase58()} className="min-w-0 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">奖励代币 Mint</div>
                  <CopyAddress pubkey={reward.rewardMint} chars={8} className="text-sm font-medium text-foreground" />
                </div>
                <div className="min-w-0 text-right">
                  <div className="text-xs text-muted-foreground">理论年化收益率</div>
                  <div className="break-all text-sm font-semibold tabular-nums text-foreground">
                    {displayRewardApr(pool, reward, status, prices)}
                  </div>
                </div>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
                <div className="min-w-0"><dt className="text-muted-foreground">可用预算</dt><dd className="break-all tabular-nums text-foreground">{displayTokenAmount(reward.freeBudget, reward.decimals)}</dd></div>
                <div className="min-w-0"><dt className="text-muted-foreground">已预留奖励</dt><dd className="break-all tabular-nums text-foreground">{displayTokenAmount(reward.reservedUnclaimed, reward.decimals)}</dd></div>
                <div className="min-w-0"><dt className="text-muted-foreground">奖励金库余额</dt><dd className="break-all tabular-nums text-foreground">{displayVaultBalance(reward.vaultBalance, reward.decimals)}</dd></div>
                <div className="min-w-0"><dt className="text-muted-foreground">奖励速率（最小单位/秒）</dt><dd className="break-all tabular-nums text-foreground">{reward.rewardRatePerSecond.toString()}</dd></div>
              </dl>
            </div>
          ))}
        </div>
        {pool.rewards.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">理论年化收益率仅供估算；测试资产可能按 $1 假设，不代表实际收益。</p>
        )}
      </div>
    </section>
  );
}
