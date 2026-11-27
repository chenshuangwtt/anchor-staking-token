import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePools } from "../hooks/usePools";
import PoolCard from "./PoolCard";
import CreatePoolModal from "./CreatePoolModal";
import { poolListState } from "../lib/poolListState";
import { Button } from "./ui/Button";
import { poolDetailPath } from "../lib/navigation";

export default function PoolList() {
  const navigate = useNavigate();
  const { pools, detailsByPool, unsupportedPools, unavailablePools, hasLoaded, isValidating, mutate, error } =
    usePools();
  const state = poolListState(
    hasLoaded,
    pools.length,
    error,
    unsupportedPools.length + unavailablePools.length,
  );
  const [showCreate, setShowCreate] = useState(false);

  return (
    <section aria-labelledby="pools-title">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 id="pools-title" className="text-2xl font-semibold text-foreground">质押池</h1>
            <span role="status" className="w-12 shrink-0 text-xs text-muted-foreground" aria-live="polite">
              {isValidating && hasLoaded && !error ? "同步中" : ""}
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">查看质押池及其当前运行状态。</p>
        </div>
        <Button size="small" onClick={() => setShowCreate(true)}>创建质押池</Button>
      </div>

      {error && (
        <div role="alert" className="mb-4 rounded-surface border border-destructive bg-surface px-4 py-3 text-sm text-destructive">
          池子查询失败{hasLoaded ? "，当前显示上次成功读取的数据" : ""}：
          {String(error.message ?? error)}
          <button type="button" onClick={() => void mutate()} className="ml-2 font-medium underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            重试
          </button>
        </div>
      )}
      {unsupportedPools.length > 0 && (
        <div role="status" className="mb-4 break-words rounded-surface border border-border bg-surface px-4 py-3 text-sm text-muted-foreground">
          已跳过 {unsupportedPools.length} 个不兼容的旧版池子：
          {unsupportedPools.map((pool) => pool.toBase58()).join(", ")}
        </div>
      )}
      {unavailablePools.map(({ pool, reason }) => (
        <div key={pool.toBase58()} role="alert" className="mb-4 break-words rounded-surface border border-destructive bg-surface px-4 py-3 text-sm text-destructive">
          池子 {pool.toBase58()} 暂不可显示：{reason}
        </div>
      ))}
      {state === "loading" ? (
        <div role="status" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <div key={item} aria-hidden="true" className="h-72 animate-pulse rounded-surface border border-border bg-surface p-5">
              <div className="h-4 w-36 rounded bg-secondary" />
              <div className="mt-8 h-7 w-28 rounded bg-secondary" />
              <div className="mt-8 h-4 w-full rounded bg-secondary" />
              <div className="mt-3 h-4 w-3/4 rounded bg-secondary" />
            </div>
          ))}
          <span className="sr-only">正在加载池子列表</span>
        </div>
      ) : state === "error" || state === "unsupported" ? null : state === "empty" ? (
        <div className="rounded-surface border border-border bg-surface px-5 py-12 text-center text-sm text-muted-foreground">
          暂无池子。可以通过上方入口创建。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {pools.map((pool) => (
            <PoolCard key={pool.pubkey.toBase58()} pool={pool} details={detailsByPool.get(pool.pubkey.toBase58())} />
          ))}
        </div>
      )}

      {showCreate && (
        <CreatePoolModal
          onClose={() => setShowCreate(false)}
          onSuccess={(pool) => {
            setShowCreate(false);
            navigate(poolDetailPath(pool));
          }}
        />
      )}
    </section>
  );
}
