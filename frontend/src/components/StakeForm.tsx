import { useEffect, useState } from "react";
import { useStakeActions } from "../hooks/useStakeActions";
import { formatAmount } from "../lib/format";
import { parseTokenAmountRaw } from "../lib/transactionInputs";
import { formatRawTokenAmount } from "../lib/rewardMath";
import { PublicKey } from "@solana/web3.js";
import type { RewardConfigInfo, UserInfo } from "../types";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";

type Tab = "stake" | "unstake" | "claim" | "emergency" | "settle";

export default function StakeForm({
  poolPubkey,
  stakingMint,
  stakingVault,
  rewards,
  emissionStopped = false,
  closing = false,
  userStake,
  openRewardEntries = 0,
  userStakingBalance,
  stakingDecimals = 6,
  onSuccess,
}: {
  poolPubkey: PublicKey;
  stakingMint: PublicKey;
  stakingVault: PublicKey;
  rewards: RewardConfigInfo[];
  emissionStopped?: boolean;
  closing?: boolean;
  userStake?: UserInfo | null;
  openRewardEntries?: number;
  userStakingBalance: number;
  stakingDecimals?: number;
  onSuccess?: () => void;
}) {
  const [tab, setTab] = useState<Tab>("stake");
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState("");
  const [lockDuration, setLockDuration] = useState(0);
  useEffect(() => {
    if (closing) setTab((current) => current === "stake" || current === "emergency" ? "unstake" : current);
  }, [closing]);

  const { stake, unstake, claimReward, emergencyWithdraw, closeRewardEntry, closeStakeAccount, loading } = useStakeActions(
    poolPubkey,
    stakingMint,
    stakingVault,
    rewards,
    onSuccess,
  );

  const tabs: { key: Tab; label: string }[] = [
    { key: "stake", label: "质押" },
    { key: "unstake", label: "解除质押" },
    { key: "claim", label: "领取奖励" },
    ...(!closing ? [{ key: "emergency" as const, label: "紧急退出" }] : []),
    ...(closing ? [{ key: "settle" as const, label: "清算" }] : []),
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const rawVal = parseTokenAmountRaw(amount, stakingDecimals);
      setAmountError("");
      const succeeded = tab === "stake" ? await stake(rawVal, lockDuration) : await unstake(rawVal);
      if (succeeded) setAmount("");
    } catch (error) {
      setAmountError(error instanceof Error ? error.message : "金额无效");
    }
  };

  return (
    <section aria-label="池子操作" className="min-w-0 overflow-hidden rounded-surface border border-border bg-surface shadow-surface">
      <div className="px-4 pt-4 sm:px-5">
        <h2 className="text-sm font-semibold text-foreground">操作</h2>
      </div>
      <div role="group" aria-label="质押操作" className="mt-3 flex overflow-x-auto border-b border-border px-2 sm:px-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`inline-flex h-10 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              tab === t.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="min-w-0 p-4 sm:p-5">
        {closing && <p className="mb-4 text-xs text-destructive">池子已永久停发；可退出本金并领取历史奖励。</p>}
        {tab === "stake" && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block text-xs font-medium text-muted-foreground">
              锁仓期限 / 固定倍率
              <select
                value={lockDuration}
                onChange={(e) => setLockDuration(Number(e.target.value))}
                className="mt-1 h-control w-full rounded-control border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value={0}>0 天 · 1.0×</option>
                <option value={2592000}>30 天 · 1.2×</option>
                <option value={7776000}>90 天 · 1.5×</option>
                <option value={15552000}>180 天 · 2.0×</option>
              </select>
            </label>
            <p className="text-xs text-muted-foreground">
              追加质押须沿用当前档位，并延长整个仓位的解锁时间。
            </p>
            <div className="text-xs text-muted-foreground">
              可用余额：{formatAmount(userStakingBalance, stakingDecimals)}
            </div>
            <Input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setAmountError(""); }}
              placeholder="输入数量（例如 100）"
              aria-label="质押数量"
              error={!!amountError}
            />
            {amountError && <p role="alert" className="text-xs text-destructive">{amountError}</p>}
            {emissionStopped && <p className="text-xs text-warning">当前池子停发，不能新增质押。</p>}
            <Button
              type="submit"
              disabled={loading || emissionStopped}
              loading={loading}
              className="min-w-28"
            >
              {loading ? "处理中..." : "质押"}
            </Button>
          </form>
        )}

        {tab === "unstake" && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="text-xs text-muted-foreground">
              已质押：{userStake ? formatRawTokenAmount(BigInt(userStake.amount.toString()), stakingDecimals) : "0"}
            </div>
            <Input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => { setAmount(e.target.value); setAmountError(""); }}
              placeholder="输入数量（例如 50）"
              aria-label="退出质押数量"
              error={!!amountError}
            />
            {amountError && <p role="alert" className="text-xs text-destructive">{amountError}</p>}
            <Button
              type="submit"
              disabled={loading}
              loading={loading}
              variant="outline"
              className="min-w-28"
            >
              {loading ? "处理中..." : "解除质押"}
            </Button>
          </form>
        )}

        {tab === "claim" && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              每种奖励 Token 分别领取已获得的奖励。
            </p>
            {rewards.length === 0 && <p className="text-sm text-muted-foreground">暂无奖励配置</p>}
            {rewards.map((r) => (
              <div key={r.pubkey.toBase58()} className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                <span className="min-w-0 break-all font-mono text-xs text-muted-foreground" title={r.rewardMint.toBase58()}>
                  {r.rewardMint.toBase58().slice(0, 8)}...{r.rewardMint.toBase58().slice(-5)}
                </span>
                <Button size="small" onClick={() => claimReward(r)} disabled={loading} loading={loading} className="min-w-24">
                  {loading ? "处理中..." : "领取奖励"}
                </Button>
              </div>
            ))}
          </div>
        )}

        {tab === "emergency" && !closing && (
          <div className="space-y-3">
            <p className="text-sm text-warning">
              紧急退出会退回全部质押本金，并放弃所有尚未领取的奖励。
            </p>
            <Button
              onClick={() => void emergencyWithdraw()}
              disabled={loading}
              loading={loading}
              variant="destructive"
            >
              {loading ? "处理中..." : "紧急退出"}
            </Button>
          </div>
        )}
        {tab === "settle" && closing && (
          <div className="space-y-3 text-xs text-muted-foreground">
            <p>先退出全部本金、分别领取奖励，再关闭各奖励条目和空仓位账户。链上会重新校验余额与债务。</p>
            {userStake?.entries.filter((entry) => entry.exists).map((entry) => {
              const config = rewards.find((r) => r.pubkey.equals(entry.rewardConfig));
              return config ? <Button key={entry.pubkey.toBase58()} size="small" variant="outline" onClick={() => void closeRewardEntry(config)} disabled={loading || !userStake.amount.isZero() || !entry.pendingReward.isZero()} className="max-w-full">关闭奖励条目 {config.rewardMint.toBase58().slice(0, 8)}...</Button> : null;
            })}
            {userStake?.stakeAccountExists && <Button size="small" variant="outline" onClick={() => void closeStakeAccount()} disabled={loading || !userStake.amount.isZero() || openRewardEntries > 0}>关闭空仓位账户</Button>}
            {openRewardEntries > 0 && <p>全部用户的奖励条目关闭后，才能回收空仓位账户。剩余：{openRewardEntries}</p>}
          </div>
        )}
      </div>
    </section>
  );
}
