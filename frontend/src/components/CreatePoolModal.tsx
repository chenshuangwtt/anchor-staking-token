import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useCreatePool } from "../hooks/useCreatePool";
import { parseRewardRate } from "../lib/rewardMath";
import { parseBoundedInteger } from "../lib/transactionInputs";
import { AppDialog } from "./ui/Dialog";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { notifyCreatedPool } from "../lib/navigation";

export default function CreatePoolModal({
  onClose,
  onSuccess,
}: {
  onClose: () => void;
  onSuccess: (pool: PublicKey) => void;
}) {
  const { createPool, loading } = useCreatePool();
  const [stakingMint, setStakingMint] = useState("");
  const [rewardMint, setRewardMint] = useState("");
  const [rewardRate, setRewardRate] = useState("1");
  const [minLock, setMinLock] = useState("0");
  const [decimals, setDecimals] = useState("6");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const update = (field: string, value: string, setter: (value: string) => void) => {
    setter(value);
    setErrors((current) => ({ ...current, [field]: "" }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (loading) return;
    const nextErrors: Record<string, string> = {};
    for (const [field, value] of [
      ["stakingMint", stakingMint],
      ["rewardMint", rewardMint],
    ]) {
      if (!value.trim()) continue;
      try {
        new PublicKey(value.trim());
      } catch {
        nextErrors[field] = "请输入有效的 Solana Mint 地址，或留空创建新 Mint";
      }
    }
    const parsedRate = parseRewardRate(rewardRate);
    if (parsedRate === null) nextErrors.rewardRate = "请输入 0 至 u64 最大值之间的整数";
    let minStakeDuration: number | undefined;
    let mintDecimals: number | undefined;
    try {
      minStakeDuration = parseBoundedInteger(minLock, 0, 365 * 86400);
    } catch (error) {
      nextErrors.minLock = error instanceof Error ? error.message : "锁仓秒数无效";
    }
    try {
      mintDecimals = parseBoundedInteger(decimals, 0, 9);
    } catch (error) {
      nextErrors.decimals = error instanceof Error ? error.message : "Mint 精度无效";
    }
    setErrors(nextErrors);
    if (
      Object.keys(nextErrors).length ||
      parsedRate === null ||
      minStakeDuration === undefined ||
      mintDecimals === undefined
    )
      return;
    const createdPool = await createPool({
      stakingMintAddress: stakingMint.trim() || undefined,
      rewardMintAddress: rewardMint.trim() || undefined,
      rewardRate: parsedRate,
      minStakeDuration,
      decimals: mintDecimals,
    });
    notifyCreatedPool(createdPool, onSuccess);
  };

  return (
    <AppDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="创建质押池"
      description="现有 Mint 可填入地址；留空将创建新 Mint。"
      busy={loading}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="pool-staking-mint" className="mb-1 block text-xs text-muted-foreground">
            质押代币 Mint
          </label>
          <Input
            id="pool-staking-mint"
            value={stakingMint}
            onChange={(e) => update("stakingMint", e.target.value, setStakingMint)}
            disabled={loading}
            error={!!errors.stakingMint}
            placeholder="Mint 地址，或留空创建"
          />
          {errors.stakingMint && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {errors.stakingMint}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="pool-reward-mint" className="mb-1 block text-xs text-muted-foreground">
            奖励代币 Mint
          </label>
          <Input
            id="pool-reward-mint"
            value={rewardMint}
            onChange={(e) => update("rewardMint", e.target.value, setRewardMint)}
            disabled={loading}
            error={!!errors.rewardMint}
            placeholder="Mint 地址，或留空创建"
          />
          {errors.rewardMint && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {errors.rewardMint}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="pool-reward-rate" className="mb-1 block text-xs text-muted-foreground">
            奖励速率（最小单位/秒，全池）
          </label>
          <Input
            id="pool-reward-rate"
            inputMode="numeric"
            value={rewardRate}
            onChange={(e) => update("rewardRate", e.target.value, setRewardRate)}
            disabled={loading}
            error={!!errors.rewardRate}
          />
          <p className="mt-1 text-xs text-muted-foreground">
            按用户有效质押份额分配；0 表示不释放。
          </p>
          {errors.rewardRate && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {errors.rewardRate}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="pool-min-lock" className="mb-1 block text-xs text-muted-foreground">
            最小锁仓时间（秒）
          </label>
          <Input
            id="pool-min-lock"
            inputMode="numeric"
            value={minLock}
            onChange={(e) => update("minLock", e.target.value, setMinLock)}
            disabled={loading}
            error={!!errors.minLock}
          />
          {errors.minLock && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {errors.minLock}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="pool-decimals" className="mb-1 block text-xs text-muted-foreground">
            新 Mint 的小数位数
          </label>
          <Input
            id="pool-decimals"
            inputMode="numeric"
            value={decimals}
            onChange={(e) => update("decimals", e.target.value, setDecimals)}
            disabled={loading}
            error={!!errors.decimals}
          />
          {errors.decimals && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {errors.decimals}
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose} disabled={loading}>
            取消
          </Button>
          <Button type="submit" loading={loading}>
            创建质押池
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}
