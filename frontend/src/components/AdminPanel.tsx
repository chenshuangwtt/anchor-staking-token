import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useAdminPools } from "../hooks/useAdminPools";
import { useAdminActions } from "../hooks/useAdminActions";
import { useWallet } from "@solana/wallet-adapter-react";
import { shortenAddress } from "../lib/format";
import CopyAddress from "./CopyAddress";
import type { RewardConfigInfo } from "../types";
import { getPoolStatus, POOL_STATUS_LABEL } from "../lib/poolStatus";
import { parseRawU64 } from "../lib/transactionInputs";
import { displayTokenAmount, displayVaultBalance } from "../lib/poolCardView";
import { adminRole, canResumePool, cannotRemoveReward, closeBlockers as getCloseBlockers, parseProposedAdmin } from "../lib/adminView";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { StatusBadge } from "./ui/Badge";

type Tab = "rewards" | "boost" | "control" | "transfer" | "close";

export default function AdminPanel() {
  const [selectedPool, setSelectedPool] = useState<string>("");
  const { endpoint, pools, unsupportedPools, hasLoaded, isLoading, error, mutate, pool, isDetailLoading, detailError, mutateDetail } =
    useAdminPools(selectedPool);
  const { publicKey } = useWallet();
  const [tab, setTab] = useState<Tab>("rewards");
  useEffect(() => { setSelectedPool(""); }, [endpoint]);
  const role = adminRole(pool ?? null, publicKey);

  const adminActions = useAdminActions(
    pool?.pubkey ?? PublicKey.default,
    pool?.stakingVault ?? PublicKey.default,
    pool?.rewards ?? [],
  );
  const status = pool ? getPoolStatus(pool) : null;
  const canResume = pool ? canResumePool(pool) : false;
  const closeBlockers = pool ? getCloseBlockers(pool) : [];

  // Rate management
  const [rateInputs, setRateInputs] = useState<Record<string, string>>({});
  const [rateErrors, setRateErrors] = useState<Record<string, string>>({});

  // Add reward
  const [newRewardMint, setNewRewardMint] = useState("");
  const [newRewardRate, setNewRewardRate] = useState("");
  const [addRewardError, setAddRewardError] = useState("");

  // Transfer admin
  const [newAdminInput, setNewAdminInput] = useState("");
  const [newAdminError, setNewAdminError] = useState("");
  let validNewAdmin = false;
  if (pool && newAdminInput.trim()) {
    try {
      parseProposedAdmin(newAdminInput, pool.admin);
      validNewAdmin = true;
    } catch {
      validNewAdmin = false;
    }
  }

  const selectPool = (next: string) => {
    setSelectedPool(next);
    setTab("rewards");
    setRateInputs({});
    setRateErrors({});
    setNewRewardMint("");
    setNewRewardRate("");
    setAddRewardError("");
    setNewAdminInput("");
    setNewAdminError("");
  };

  if (isLoading && !hasLoaded) {
    return <div role="status" className="py-12 text-sm text-muted-foreground">正在加载可管理的池子...</div>;
  }

  if (error && !hasLoaded) {
    return (
      <div role="alert" className="rounded-surface border border-destructive bg-surface px-4 py-5 text-sm text-destructive">
        池子查询失败：{String(error.message ?? error)}{" "}
        <button type="button" onClick={() => void mutate()} className="underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          重试
        </button>
      </div>
    );
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "rewards", label: "奖励管理" },
    { key: "boost", label: "锁仓加成" },
    { key: "control", label: "暂停 / 恢复" },
    { key: "transfer", label: "转移管理员" },
    { key: "close", label: "关闭与清算" },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">管理后台</h1>
        <p className="mt-1 text-sm text-muted-foreground">管理所选池子的奖励、运行状态与清算流程。</p>
      </div>
      {error && (
        <div role="alert" className="rounded-surface border border-destructive bg-surface px-4 py-3 text-sm text-destructive">
          池子同步失败，显示上次成功读取的数据：{String(error.message ?? error)}
        </div>
      )}
      {unsupportedPools.length > 0 && (
        <div role="status" className="rounded-surface border border-border bg-surface px-4 py-3 text-sm text-muted-foreground">
          已跳过 {unsupportedPools.length} 个不兼容的旧版池子。
        </div>
      )}
      <section aria-label="选择质押池" className="flex flex-wrap items-end justify-between gap-4 rounded-surface border border-border bg-surface p-4 shadow-surface">
        <div className="w-full max-w-md min-w-0">
          <label htmlFor="admin-pool" className="mb-1 block text-xs font-medium text-muted-foreground">选择质押池</label>
          <select
            id="admin-pool"
            value={pools.some((p) => p.pubkey.toBase58() === selectedPool) ? selectedPool : ""}
            onChange={(e) => selectPool(e.target.value)}
            className="h-control w-full rounded-control border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">-- 请选择 --</option>
            {pools.map((p) => (
              <option key={p.pubkey.toBase58()} value={p.pubkey.toBase58()}>
                {shortenAddress(p.pubkey, 6)}（{POOL_STATUS_LABEL[p.status]}，{p.rewardCount} 种奖励）
              </option>
            ))}
          </select>
        </div>
        {pool && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <StatusBadge status={status!.status} projected={status!.projected} />
            <span>{pool.rewardCount} 种奖励代币</span>
            <CopyAddress pubkey={pool.pubkey} chars={6} />
          </div>
        )}
      </section>

      {detailError && (
        <div role="alert" className="rounded-surface border border-destructive bg-surface px-4 py-3 text-sm text-destructive">
          所选池子读取失败：{String(detailError.message ?? detailError)}{" "}
          <button type="button" onClick={() => void mutateDetail()} className="underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">重试</button>
        </div>
      )}
      {!pool ? (
        <div className="py-10 text-sm text-muted-foreground">
          {isDetailLoading ? "正在加载所选池子..." : detailError ? "所选池子暂不可管理。" : pools.length === 0 ? "当前没有可管理的新版本池子。" : "请选择要管理的池子。"}
        </div>
      ) : role === "viewer" ? (
        <div className="space-y-2 rounded-surface border border-border bg-surface p-5 text-sm text-muted-foreground">
          <p>{publicKey ? "当前钱包不是该池子的管理员。" : "连接管理员钱包后可执行管理操作。"}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs">当前管理员 <CopyAddress pubkey={pool.admin} chars={8} /></div>
        </div>
      ) : role === "pending" ? (
        <div className="space-y-4 rounded-surface border border-border bg-surface p-5">
          <p className="text-sm text-warning">当前钱包已被提名为新管理员，接受后才能执行管理操作。</p>
          <Button
            onClick={adminActions.acceptAdmin}
            disabled={adminActions.loading}
            loading={adminActions.loading}
          >
            {adminActions.loading ? "处理中..." : "接受管理员提名"}
          </Button>
        </div>
      ) : (
        <div className="grid min-w-0 grid-cols-1 overflow-hidden rounded-surface border border-border bg-surface shadow-surface lg:grid-cols-[12rem_minmax(0,1fr)]">
          <nav aria-label="管理功能" className="border-b border-border bg-secondary p-3 lg:border-b-0 lg:border-r">
            <div className="mb-2 text-xs font-medium text-muted-foreground">常规管理</div>
            <div role="group" aria-label="常规管理" className="flex flex-wrap gap-1 lg:flex-col">
              {tabs.slice(0, 3).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={tab === t.key}
                  onClick={() => setTab(t.key)}
                  className={`rounded-control px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    tab === t.key
                      ? "bg-surface text-primary shadow-surface"
                      : "text-muted-foreground hover:bg-surface hover:text-foreground"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="mb-2 mt-4 text-xs font-medium text-muted-foreground">权限与生命周期</div>
            <div role="group" aria-label="权限与生命周期" className="flex flex-wrap gap-1 lg:flex-col">
              {tabs.slice(3).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={tab === t.key}
                  onClick={() => setTab(t.key)}
                  className={`rounded-control px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    tab === t.key
                      ? "bg-surface text-primary shadow-surface"
                      : "text-muted-foreground hover:bg-surface hover:text-foreground"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </nav>

          <div className="min-w-0 p-4 sm:p-5">
            {tab === "rewards" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold text-foreground">奖励管理</h2>
                  <p className="mt-1 text-xs text-muted-foreground">奖励速率表示整个池子每秒释放的奖励代币最小单位。</p>
                </div>
                <section aria-label="当前奖励配置" className="min-w-0">
                  <h3 className="text-sm font-medium text-foreground">当前奖励配置 <span className="text-muted-foreground">({pool.rewards.length})</span></h3>
                  {pool.rewards.length === 0 && <p className="mt-3 text-sm text-muted-foreground">当前没有奖励配置。</p>}
                  <div className="mt-2 divide-y divide-border border-t border-border">
                    {pool.rewards.map((r: RewardConfigInfo) => (
                      <div key={r.pubkey.toBase58()} className="min-w-0 space-y-3 py-4">
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                          <CopyAddress pubkey={r.rewardMint} chars={8} className="text-sm font-medium text-foreground" />
                          <span className="text-xs text-muted-foreground">{r.decimals} 位小数</span>
                        </div>
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
                          <div className="min-w-0"><dt className="text-muted-foreground">奖励速率（最小单位/秒）</dt><dd className="break-all font-medium tabular-nums text-foreground">{r.rewardRatePerSecond.toString()}</dd></div>
                          <div className="min-w-0"><dt className="text-muted-foreground">金库余额</dt><dd className="break-all font-medium tabular-nums text-foreground">{displayVaultBalance(r.vaultBalance, r.decimals)}</dd></div>
                          <div className="min-w-0"><dt className="text-muted-foreground">可用预算</dt><dd className="break-all font-medium tabular-nums text-foreground">{displayTokenAmount(r.freeBudget, r.decimals)}</dd></div>
                          <div className="min-w-0"><dt className="text-muted-foreground">已预留奖励</dt><dd className="break-all font-medium tabular-nums text-foreground">{displayTokenAmount(r.reservedUnclaimed, r.decimals)}</dd></div>
                        </dl>
                        {!pool.closing && (
                          <div className="flex flex-wrap items-end gap-2">
                            <div className="min-w-0 w-full max-w-64">
                              <label htmlFor={`rate-${r.pubkey.toBase58()}`} className="mb-1 block text-xs text-muted-foreground">新奖励速率（最小单位/秒）</label>
                              <Input
                                id={`rate-${r.pubkey.toBase58()}`}
                                type="text"
                                inputMode="numeric"
                                placeholder="0 或非负整数"
                                value={rateInputs[r.pubkey.toBase58()] ?? ""}
                                error={!!rateErrors[r.pubkey.toBase58()]}
                                onChange={(e) => {
                                  const key = r.pubkey.toBase58();
                                  setRateInputs((current) => ({ ...current, [key]: e.target.value }));
                                  setRateErrors((current) => ({ ...current, [key]: "" }));
                                }}
                              />
                            </div>
                            <Button
                              size="small"
                              onClick={() => {
                                try {
                                  const key = r.pubkey.toBase58();
                                  const val = parseRawU64(rateInputs[key] ?? "");
                                  setRateErrors((current) => ({ ...current, [key]: "" }));
                                  void adminActions.updateRate(val, r.pubkey);
                                } catch (error) {
                                  const key = r.pubkey.toBase58();
                                  setRateErrors((current) => ({ ...current, [key]: error instanceof Error ? error.message : "奖励率无效" }));
                                }
                              }}
                              disabled={adminActions.loading}
                              loading={adminActions.loading}
                            >
                              更新速率
                            </Button>
                          </div>
                        )}
                        {rateErrors[r.pubkey.toBase58()] && <p role="alert" className="text-xs text-destructive">{rateErrors[r.pubkey.toBase58()]}</p>}
                        <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-3">
                          <Button
                            size="small"
                            variant="outline"
                            onClick={() => adminActions.withdrawReward(r)}
                            disabled={adminActions.loading || r.freeBudget.isZero()}
                            className="text-destructive"
                          >
                            提取全部可用预算
                          </Button>
                          <Button
                            size="small"
                            variant="destructive"
                            onClick={() => adminActions.removeReward(r.rewardMint)}
                            disabled={adminActions.loading || cannotRemoveReward(pool, r)}
                          >
                            移除奖励
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {!pool.closing && <section aria-label="添加奖励" className="space-y-3 border-t border-border pt-5">
                  <h3 className="text-sm font-medium text-foreground">添加奖励</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="new-reward-mint" className="mb-1 block text-xs text-muted-foreground">奖励代币 Mint</label>
                      <Input
                        id="new-reward-mint"
                        value={newRewardMint}
                        onChange={(e) => { setNewRewardMint(e.target.value); setAddRewardError(""); }}
                        placeholder="奖励代币 Mint 地址"
                      />
                    </div>
                    <div>
                      <label htmlFor="new-reward-rate" className="mb-1 block text-xs text-muted-foreground">奖励速率（最小单位/秒）</label>
                      <Input
                        id="new-reward-rate"
                        type="text"
                        inputMode="numeric"
                        value={newRewardRate}
                        onChange={(e) => { setNewRewardRate(e.target.value); setAddRewardError(""); }}
                        placeholder="0 或非负整数"
                      />
                    </div>
                  </div>
                  <Button
                    onClick={async () => {
                      try {
                        const mint = new PublicKey(newRewardMint);
                        const rate = parseRawU64(newRewardRate);
                        if (await adminActions.addReward(mint, rate)) {
                          setNewRewardMint("");
                          setNewRewardRate("");
                        }
                      } catch (error) {
                        setAddRewardError(error instanceof Error ? error.message : "奖励参数无效");
                      }
                    }}
                    disabled={adminActions.loading || !newRewardMint || !newRewardRate}
                    loading={adminActions.loading}
                  >
                    {adminActions.loading ? "处理中..." : "添加奖励"}
                  </Button>
                  {addRewardError && <p role="alert" className="text-xs text-destructive">{addRewardError}</p>}
                </section>}
              </div>
            )}

            {tab === "boost" && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-base font-semibold text-foreground">锁仓加成</h2>
                  <p className="mt-1 text-xs text-muted-foreground">当前合约按用户选择的固定锁仓档位计算有效份额；追加质押需沿用档位并更新解锁时间。</p>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-border pb-4 text-xs sm:grid-cols-4">
                  {[["0 天", "1.0x", "10,000"], ["30 天", "1.2x", "12,000"], ["90 天", "1.5x", "15,000"], ["180 天", "2.0x", "20,000"]].map(([duration, multiple, bps]) => (
                    <div key={duration}><dt className="text-muted-foreground">{duration}</dt><dd className="mt-1 font-medium text-foreground">{multiple} <span className="font-normal text-muted-foreground">({bps} bps)</span></dd></div>
                  ))}
                </dl>
                <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                  <div><dt className="text-muted-foreground">有效份额</dt><dd className="mt-1 break-all font-medium tabular-nums text-foreground">{pool.totalBoostedShares.toString()}</dd></div>
                  <div><dt className="text-muted-foreground">池级兼容参数 · 最高加成 bps</dt><dd className="mt-1 tabular-nums text-foreground">{pool.maxBoostBps}</dd></div>
                  <div><dt className="text-muted-foreground">池级兼容参数 · 加成周期</dt><dd className="mt-1 tabular-nums text-foreground">{pool.boostMaxPeriod.toString()} 秒</dd></div>
                </dl>
                <p className="text-xs text-muted-foreground">固定档位由合约定义；当前页面无可编辑的 Boost 配置项。</p>
              </div>
            )}

            {tab === "control" && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-base font-semibold text-foreground">暂停 / 恢复</h2>
                  <div className="mt-2"><StatusBadge status={status!.status} projected={status!.projected} /></div>
                </div>
                <p className="text-sm text-muted-foreground">
                  {pool.closing
                    ? "池子已永久停发，不能恢复。用户仍可领取历史奖励并退出本金。"
                    : pool.paused
                      ? "管理员已暂停新增质押和奖励释放；恢复需要每个启用的奖励配置仍有预算。"
                      : pool.rewardsExhausted
                        ? "奖励预算已耗尽；补充预算不会自动恢复，需单独执行恢复操作。"
                        : status?.projected
                          ? "按当前时间推算预算可能已耗尽，待链上交易结算。"
                          : "池子正在运行，可暂停新增质押和奖励释放。"}
                </p>
                {!pool.closing && (pool.paused || pool.rewardsExhausted) && (
                  <Button
                    onClick={adminActions.unpause}
                    disabled={adminActions.loading || !canResume}
                    loading={adminActions.loading}
                  >
                    {adminActions.loading ? "处理中..." : "恢复质押池"}
                  </Button>
                )}
                {!pool.closing && !pool.paused && !pool.rewardsExhausted && (
                  <Button
                    variant="outline"
                    onClick={adminActions.pause}
                    disabled={adminActions.loading}
                    loading={adminActions.loading}
                  >
                    {adminActions.loading ? "处理中..." : "暂停质押池"}
                  </Button>
                )}
                {!pool.closing && (pool.paused || pool.rewardsExhausted) && !canResume && (
                  <div role="status" className="text-xs text-warning">至少一个启用的奖励配置预算不足，无法恢复。</div>
                )}
              </div>
            )}

            {tab === "transfer" && (
              <div className="max-w-2xl space-y-5">
                <div>
                  <h2 className="text-base font-semibold text-foreground">转移管理员</h2>
                  <p className="mt-1 text-xs text-muted-foreground">高风险权限变更。目标钱包接受提名后，当前钱包将失去管理权限。</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  当前管理员 <CopyAddress pubkey={pool.admin} chars={8} className="text-foreground" />
                </div>
                {!pool.pendingAdmin.equals(PublicKey.default) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-warning">
                    待接受提名 <CopyAddress pubkey={pool.pendingAdmin} chars={8} />
                    <span>目标钱包需自行接受。</span>
                  </div>
                )}
                <div>
                  <label htmlFor="new-admin" className="mb-1 block text-xs font-medium text-muted-foreground">新管理员地址</label>
                  <Input
                    id="new-admin"
                    value={newAdminInput}
                    onChange={(e) => { setNewAdminInput(e.target.value); setNewAdminError(""); }}
                    placeholder="新管理员钱包地址"
                    error={!!newAdminError}
                  />
                  {newAdminInput.trim() && !newAdminError && <p role="status" className={`mt-1 text-xs ${validNewAdmin ? "text-success" : "text-muted-foreground"}`}>{validNewAdmin ? "地址格式有效，提交前请在弹窗核对完整地址。" : "请输入不同于当前管理员的有效 Solana 地址。"}</p>}
                  {newAdminError && <p role="alert" className="mt-1 text-xs text-destructive">{newAdminError}</p>}
                </div>
                <Button
                  onClick={() => {
                    try {
                      const next = parseProposedAdmin(newAdminInput, pool.admin);
                      setNewAdminError("");
                      void adminActions.transferAdmin(next.toBase58());
                    } catch (error) {
                      setNewAdminError(error instanceof Error ? error.message : "管理员地址无效");
                    }
                  }}
                  disabled={adminActions.loading || !newAdminInput}
                  loading={adminActions.loading}
                  variant="destructive"
                >
                  {adminActions.loading ? "处理中..." : "提议转移"}
                </Button>
              </div>
            )}

            {tab === "close" && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-semibold text-foreground">关闭与清算</h2>
                  <div className="mt-2"><StatusBadge status={status!.status} projected={status!.projected} /></div>
                </div>

                <section aria-label="本金与份额" className="border-t border-border pt-4">
                  <h3 className="text-sm font-medium text-foreground">本金与有效份额</h3>
                  <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                    <div><dt className="text-muted-foreground">总质押量</dt><dd className="mt-1 break-all font-medium tabular-nums text-foreground">{displayTokenAmount(pool.totalStaked, pool.stakingDecimals)}</dd></div>
                    <div><dt className="text-muted-foreground">有效份额（原始单位）</dt><dd className="mt-1 break-all font-medium tabular-nums text-foreground">{pool.totalBoostedShares.toString()}</dd></div>
                    <div><dt className="text-muted-foreground">质押金库余额</dt><dd className="mt-1 text-muted-foreground">未读取，最终链上核验</dd></div>
                  </dl>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">质押金库 <CopyAddress pubkey={pool.stakingVault} chars={8} /></div>
                </section>

                <section aria-label="用户账户" className="border-t border-border pt-4">
                  <h3 className="text-sm font-medium text-foreground">用户账户</h3>
                  <dl className="mt-3 grid grid-cols-2 gap-4 text-xs">
                    <div><dt className="text-muted-foreground">未关闭的用户仓位</dt><dd className="mt-1 font-medium tabular-nums text-foreground">{pool.openUserStakes}</dd></div>
                    <div><dt className="text-muted-foreground">未关闭的奖励条目</dt><dd className="mt-1 font-medium tabular-nums text-foreground">{pool.openRewardEntries}</dd></div>
                  </dl>
                </section>

                <section aria-label="奖励清算" className="border-t border-border pt-4">
                  <h3 className="text-sm font-medium text-foreground">奖励配置 <span className="text-muted-foreground">({pool.rewardCount})</span></h3>
                  {pool.rewards.length === 0 && <p className="mt-2 text-xs text-muted-foreground">当前无奖励配置。</p>}
                  <div className="mt-2 divide-y divide-border">
                    {pool.rewards.map((r) => (
                      <div key={r.pubkey.toBase58()} className="min-w-0 py-3 text-xs">
                        <div className="flex flex-wrap items-center gap-2"><span className="text-muted-foreground">奖励代币 Mint</span><CopyAddress pubkey={r.rewardMint} chars={8} className="text-foreground" /></div>
                        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                          <div><dt className="text-muted-foreground">金库余额</dt><dd className="break-all tabular-nums text-foreground">{displayVaultBalance(r.vaultBalance, r.decimals)}</dd></div>
                          <div><dt className="text-muted-foreground">可用预算</dt><dd className="break-all tabular-nums text-foreground">{displayTokenAmount(r.freeBudget, r.decimals)}</dd></div>
                          <div><dt className="text-muted-foreground">已预留奖励</dt><dd className="break-all tabular-nums text-foreground">{displayTokenAmount(r.reservedUnclaimed, r.decimals)}</dd></div>
                        </dl>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-muted-foreground">奖励金库 <CopyAddress pubkey={r.rewardVault} chars={8} /></div>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">当前列表未提供已结算待领取汇总；不能据此推断余额或债务已清零。</p>
                </section>

                <section aria-label="清算操作" className="space-y-3 border-t border-border pt-4">
                  {!pool.closing ? (
                    <>
                      <p className="text-sm text-destructive">进入关闭中状态后不可恢复；立即停止新增奖励。用户仍可领取历史奖励及退出本金。</p>
                      <Button variant="destructive" loading={adminActions.loading} onClick={() => void adminActions.beginClose()} disabled={adminActions.loading}>开始关闭清算</Button>
                    </>
                  ) : (
                    <>
                      <h3 className="text-sm font-medium text-foreground">清算检查</h3>
                      {closeBlockers.length > 0 ? (
                        <ul role="status" className="list-disc space-y-1 pl-5 text-xs text-warning">
                          {closeBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
                        </ul>
                      ) : (
                        <p role="status" className="text-xs text-muted-foreground">已读取的基础条件无阻碍；金库余额与剩余债务仍由链上交易复核。</p>
                      )}
                      <p className="text-xs text-muted-foreground">最终销户不可撤销；只在用户仓位、奖励配置与链上余额条件均满足时成功。</p>
                      <Button variant="destructive" loading={adminActions.loading} onClick={() => { void adminActions.closePool(); }} disabled={adminActions.loading || closeBlockers.length > 0}>最终销户</Button>
                    </>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
