import { useParams, Link } from "react-router-dom";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { usePoolDetail } from "../hooks/usePoolDetail";
import { usePrices } from "../hooks/usePrices";
import PoolStats from "./PoolStats";
import StakeForm from "./StakeForm";
import UserInfo from "./UserInfo";
import FundVaultForm from "./FundVaultForm";
import CopyAddress from "./CopyAddress";
import TransactionHistory from "./TransactionHistory";
import { getPoolStatus } from "../lib/poolStatus";
import { StatusBadge } from "./ui/Badge";
import { poolStatusNote } from "../lib/poolDetailView";

export default function PoolDetail() {
  const { poolPubkey: raw } = useParams<{ poolPubkey: string }>();
  const { publicKey } = useWallet();

  let poolPubkey: PublicKey | null = null;
  try {
    if (raw) poolPubkey = new PublicKey(raw);
  } catch {}

  const { data, isLoading, isPositionLoading, positionError, hasPositionData, error } =
    usePoolDetail(poolPubkey);

  const rewardMints = data?.pool.rewards.map((r) => r.rewardMint.toBase58()) ?? [];
  const { data: prices } = usePrices(
    data ? [data.pool.stakingMint.toBase58(), ...rewardMints] : [],
  );
  const stakingPrice = prices?.get(data?.pool.stakingMint.toBase58() ?? "") ?? null;
  const rewardPrices = new Map(rewardMints.map((m) => [m, prices?.get(m) ?? null]));

  if (!poolPubkey) {
    return (
      <div role="alert" className="py-12 text-sm text-destructive">无效的池子地址</div>
    );
  }

  if (isLoading && !data) {
    return <div role="status" className="py-12 text-sm text-muted-foreground">正在加载质押池...</div>;
  }

  if (!data) {
    const accountGone = error && String(error.message ?? error).includes("PoolState") && String(error.message ?? error).includes("不存在");
    return (
      <div className="space-y-5">
        <Link to="/" className="text-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">← 质押池</Link>
        <div role="alert" className="rounded-surface border border-border bg-surface px-4 py-5 text-sm text-destructive">
          {accountGone ? "池子账户已不存在，可能已最终清算；历史记录仍可尝试读取。" : error ? `池子查询失败：${String(error.message ?? error)}` : "未找到质押池"}
        </div>
        {accountGone && <TransactionHistory poolPubkey={poolPubkey} />}
      </div>
    );
  }

  const { pool, userStake, stakingVaultBalance, userStakingTokenBalance, stakingDecimals } = data;
  const { status, projected } = getPoolStatus(pool);
  const statusNote = poolStatusNote(status, projected);

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-surface border border-destructive bg-surface px-4 py-3 text-sm text-destructive">
          数据同步失败，以下为上次成功读取的数据：{String(error.message ?? error)}
        </div>
      )}
      <div className="space-y-2">
        <Link to="/" className="inline-flex rounded-control text-sm text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          ← 质押池
        </Link>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-2xl font-semibold text-foreground">质押池详情</h1>
          <StatusBadge status={status} projected={projected} />
        </div>
        <CopyAddress pubkey={pool.pubkey} chars={8} className="text-xs text-muted-foreground" />
        {statusNote && <p className="text-sm text-muted-foreground">{statusNote}</p>}
      </div>

      <PoolStats
        pool={pool}
        stakingVaultBalance={stakingVaultBalance}
        stakingPrice={stakingPrice}
        rewardPrices={rewardPrices}
      />

      <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="min-w-0">
          <StakeForm
            poolPubkey={pool.pubkey}
            stakingMint={pool.stakingMint}
            stakingVault={pool.stakingVault}
            rewards={pool.rewards}
            emissionStopped={status !== "Active"}
            closing={pool.closing}
            userStake={userStake}
            openRewardEntries={pool.openRewardEntries}
            userStakingBalance={userStakingTokenBalance}
            stakingDecimals={stakingDecimals}
          />
        </div>
        <div className="min-w-0 space-y-5">
          {isPositionLoading ? (
            <div role="status" className="rounded-surface border border-border bg-surface px-4 py-5 text-sm text-muted-foreground">正在同步当前钱包仓位...</div>
          ) : positionError && !hasPositionData ? (
            <div role="alert" className="rounded-surface border border-destructive bg-surface px-4 py-5 text-sm text-destructive">
              当前钱包仓位读取失败，不能确认余额和待领收益。
            </div>
          ) : (
            <UserInfo
              userStake={userStake}
              walletConnected={Boolean(publicKey)}
              minStakeDuration={pool.minStakeDuration.toNumber()}
              maxBoostBps={pool.maxBoostBps}
              boostMaxPeriod={pool.boostMaxPeriod.toNumber()}
              rewards={pool.rewards}
              emissionStopped={status !== "Active"}
              totalBoostedShares={pool.totalBoostedShares}
              stakingDecimals={stakingDecimals}
            />
          )}
          {!pool.closing && (
            <FundVaultForm
              poolPubkey={pool.pubkey}
              stakingMint={pool.stakingMint}
              stakingVault={pool.stakingVault}
              rewards={pool.rewards}
            />
          )}
        </div>
      </div>

      <TransactionHistory poolPubkey={pool.pubkey} />
    </div>
  );
}
