import { useState, useEffect } from "react";
import { formatDuration, formatTimestamp } from "../lib/format";
import type { UserInfo as UserInfoType, RewardConfigInfo } from "../types";
import type BN from "bn.js";
import { estimateRewardRaw, formatRawTokenAmount } from "../lib/rewardMath";
import CopyAddress from "./CopyAddress";

export default function UserInfo({
  userStake,
  walletConnected = false,
  minStakeDuration,
  maxBoostBps = 10000,
  boostMaxPeriod = 0,
  rewards,
  emissionStopped = false,
  totalBoostedShares,
  stakingDecimals = 6,
}: {
  userStake: UserInfoType | null;
  walletConnected?: boolean;
  minStakeDuration: number;
  maxBoostBps?: number;
  boostMaxPeriod?: number;
  rewards: RewardConfigInfo[];
  emissionStopped?: boolean;
  totalBoostedShares: BN;
  stakingDecimals?: number;
}) {
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  useEffect(() => {
    if (!userStake || minStakeDuration <= 0) {
      setCooldownRemaining(0);
      return;
    }
    const tick = () => {
      const elapsed = Math.floor(Date.now() / 1000) - userStake.lastStakeTime.toNumber();
      setCooldownRemaining(Math.max(0, minStakeDuration - elapsed));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [userStake, minStakeDuration]);

  if (!userStake) {
    return (
      <section aria-label="当前仓位" className="rounded-surface border border-border bg-surface p-4 shadow-surface">
        <h2 className="text-sm font-semibold text-foreground">我的仓位</h2>
        <p className="mt-3 text-sm text-muted-foreground">
          {walletConnected ? "当前钱包暂无仓位或待领取奖励。" : "连接钱包后查看个人仓位与奖励；公开池子仍可浏览。"}
        </p>
      </section>
    );
  }

  const hasStake = !userStake.amount.isZero();
  const now = Math.floor(Date.now() / 1000);
  const unlockTime = userStake.unlockTime.toNumber();
  const rewardRows = rewards.map((reward) => {
    const entry = userStake.entries.find((item) => item.rewardConfig.equals(reward.pubkey));
    const canEstimate = !emissionStopped && hasStake && reward.rewardRatePerSecond.gtn(0);
    const rate = BigInt(reward.rewardRatePerSecond.toString());
    const userShares = BigInt(userStake.boostedShares.toString());
    const totalShares = BigInt(totalBoostedShares.toString());
    return {
      reward,
      pending: entry && entry.exists !== false ? formatRawTokenAmount(BigInt(entry.pendingReward.toString()), reward.decimals) : "—",
      hourly: canEstimate ? estimateRewardRaw(rate, userShares, totalShares, 3600n) : null,
      daily: canEstimate ? estimateRewardRaw(rate, userShares, totalShares, 86400n) : null,
    };
  });

  return (
    <section aria-label="当前仓位" className="min-w-0 rounded-surface border border-border bg-surface p-4 shadow-surface sm:p-5">
      <h2 className="text-sm font-semibold text-foreground">我的仓位</h2>
      <div className="mt-4">
        <div className="text-xs text-muted-foreground">已质押</div>
        <div className="mt-1 break-all text-xl font-semibold tabular-nums text-foreground">
          {formatRawTokenAmount(BigInt(userStake.amount.toString()), stakingDecimals)}
        </div>
      </div>
      {hasStake && (
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
          <div><dt className="text-muted-foreground">Boost 加成</dt><dd className="mt-0.5 font-medium tabular-nums text-foreground">{(userStake.boostBps / 10000).toFixed(2)}x</dd></div>
          <div><dt className="text-muted-foreground">锁仓状态</dt><dd className="mt-0.5 font-medium text-foreground">{unlockTime > now ? "锁定中" : "已到解锁时间"}</dd></div>
          {unlockTime > now && <div className="col-span-2"><dt className="text-muted-foreground">解锁时间</dt><dd className="mt-0.5 text-foreground">{formatTimestamp(unlockTime)}</dd></div>}
          {cooldownRemaining > 0 && <div className="col-span-2"><dt className="text-muted-foreground">最短等待</dt><dd className="mt-0.5 text-warning">{formatDuration(cooldownRemaining)}</dd></div>}
          {userStake.stakeAccountExists !== false && userStake.initialStakeTime.gtn(0) && (
            <div className="col-span-2"><dt className="text-muted-foreground">质押起始时间</dt><dd className="mt-0.5 text-foreground">{formatTimestamp(userStake.initialStakeTime.toNumber())}</dd></div>
          )}
          {maxBoostBps > 10000 && <div className="col-span-2 text-muted-foreground">最高 {(maxBoostBps / 10000).toFixed(1)}x · {formatDuration(boostMaxPeriod)} 达到最高档</div>}
        </dl>
      )}

      <div className="mt-4 border-t border-border pt-3">
        <h3 className="text-xs font-semibold text-foreground">奖励明细</h3>
        <p className="mt-1 text-xs text-muted-foreground">已结算待领取为链上记录；每小时、每天为预计未结算奖励，不保证支付。</p>
        {emissionStopped && <p className="mt-1 text-xs text-warning">当前停发，不再产生新增奖励；已结算待领取不受影响。</p>}
        {rewardRows.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">暂无奖励配置</p>
        ) : (
          <table className="mt-2 w-full table-fixed text-[11px] sm:text-xs">
            <colgroup><col className="w-[28%]" /><col className="w-[26%]" /><col className="w-[23%]" /><col className="w-[23%]" /></colgroup>
            <thead><tr className="border-b border-border text-muted-foreground">
              <th scope="col" className="pb-1 text-left font-medium">奖励 Mint</th>
              <th scope="col" className="pb-1 text-right font-medium">已结算待领取</th>
              <th scope="col" className="pb-1 text-right font-medium">预计每小时</th>
              <th scope="col" className="pb-1 text-right font-medium">预计每天</th>
            </tr></thead>
            <tbody className="divide-y divide-border">
              {rewardRows.map(({ reward, pending, hourly, daily }) => (
                <tr key={reward.pubkey.toBase58()}>
                  <td className="min-w-0 py-1.5 pr-1 align-top"><CopyAddress pubkey={reward.rewardMint} chars={3} className="max-w-full text-muted-foreground" /></td>
                  <td className="break-all py-1.5 pl-1 text-right align-top font-medium tabular-nums text-success">{pending}</td>
                  <td className="break-all py-1.5 pl-1 text-right align-top tabular-nums text-foreground">{hourly === null ? "—" : formatRawTokenAmount(hourly, reward.decimals)}</td>
                  <td className="break-all py-1.5 pl-1 text-right align-top tabular-nums text-foreground">{daily === null ? "—" : formatRawTokenAmount(daily, reward.decimals)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
