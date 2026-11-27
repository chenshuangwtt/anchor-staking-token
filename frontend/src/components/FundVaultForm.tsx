import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useStakeActions } from "../hooks/useStakeActions";
import type { RewardConfigInfo } from "../types";
import { parseTokenAmountRaw } from "../lib/transactionInputs";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import CopyAddress from "./CopyAddress";

export default function FundVaultForm({
  poolPubkey,
  stakingMint,
  stakingVault,
  rewards,
  onSuccess,
}: {
  poolPubkey: PublicKey;
  stakingMint: PublicKey;
  stakingVault: PublicKey;
  rewards: RewardConfigInfo[];
  onSuccess?: () => void;
}) {
  const [amount, setAmount] = useState("");
  const [amountError, setAmountError] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);

  const { fundRewardVault, loading } = useStakeActions(
    poolPubkey,
    stakingMint,
    stakingVault,
    rewards,
    onSuccess,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const selected = rewards[selectedIdx];
    if (!selected) return;
    try {
      const rawVal = parseTokenAmountRaw(amount, selected.decimals);
      setAmountError("");
      if (await fundRewardVault(rawVal, selected)) setAmount("");
    } catch (error) {
      setAmountError(error instanceof Error ? error.message : "金额无效");
    }
  };

  if (rewards.length === 0) return null;

  return (
    <section aria-label="奖励金库充值" className="rounded-surface border border-border bg-surface p-4 shadow-surface sm:p-5">
      <h2 className="text-sm font-semibold text-foreground">充值奖励金库</h2>
      <p className="mt-1 text-xs text-muted-foreground">补充奖励预算不会自动恢复停发池。</p>
      {rewards.length > 1 && (
        <select
          value={selectedIdx}
          onChange={(e) => setSelectedIdx(Number(e.target.value))}
          aria-label="选择奖励代币"
          className="mt-3 h-control w-full rounded-control border border-input bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {rewards.map((r, i) => (
            <option key={r.pubkey.toBase58()} value={i}>
              {r.rewardMint.toBase58().slice(0, 8)}...（速率：{r.rewardRatePerSecond.toString()}/秒）
            </option>
          ))}
        </select>
      )}
      {rewards.length === 1 && <CopyAddress pubkey={rewards[0].rewardMint} chars={6} className="mt-3 text-xs text-muted-foreground" />}
      <form onSubmit={handleSubmit} className="mt-3 flex min-w-0 flex-wrap items-start gap-2">
        <Input
          type="text"
          inputMode="decimal"
          value={amount}
          onChange={(e) => { setAmount(e.target.value); setAmountError(""); }}
          placeholder="输入充值数量（如 1000）"
          aria-label="充值奖励数量"
          error={!!amountError}
          className="min-w-40 flex-1"
        />
        <Button
          type="submit"
          disabled={loading}
          loading={loading}
          variant="outline"
        >
          {loading ? "处理中..." : "充值"}
        </Button>
      </form>
      {amountError && <p role="alert" className="mt-2 text-xs text-destructive">{amountError}</p>}
    </section>
  );
}
