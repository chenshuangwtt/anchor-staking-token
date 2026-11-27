import { useMemo } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import useSWR from "swr";
import { useReadOnlyProgram } from "./useReadOnlyProgram";
import { fetchPoolPublic, rpcTokenReader } from "../lib/poolQueries";
import { fetchUserPosition } from "../lib/positionQueries";
import { queryKeys } from "../lib/queryKeys";
import { QUERY_POLICY } from "../lib/queryPolicy";
import type { PoolDetailData } from "../types";

/** 公开池子状态与钱包私有仓位分开缓存，切换钱包不重查整池。 */
export function usePoolDetail(poolPubkey: PublicKey | null) {
  const { program, connection } = useReadOnlyProgram();
  const { publicKey } = useWallet();
  const reader = useMemo(() => rpcTokenReader(connection), [connection]);
  const poolKey = poolPubkey?.toBase58();
  const walletKey = publicKey?.toBase58();
  const endpoint = connection.rpcEndpoint;

  const publicQuery = useSWR(
    poolKey ? queryKeys.pool(endpoint, poolKey) : null,
    () => fetchPoolPublic(program, reader, new PublicKey(poolKey!), connection),
    QUERY_POLICY.detail,
  );
  const rewardSet =
    publicQuery.data?.pool.rewards.map((reward) => reward.pubkey.toBase58()).join(",") ?? "";

  const positionQuery = useSWR(
    poolKey && walletKey && publicQuery.data
      ? queryKeys.position(endpoint, poolKey, walletKey, rewardSet)
      : null,
    () => fetchUserPosition(program, reader, publicQuery.data!.pool, new PublicKey(walletKey!)),
    QUERY_POLICY.detail,
  );

  const data: PoolDetailData | null = publicQuery.data
    ? {
        ...publicQuery.data,
        userStake: walletKey ? (positionQuery.data?.userStake ?? null) : null,
        userStakingTokenBalance: walletKey ? (positionQuery.data?.userStakingTokenBalance ?? 0) : 0,
      }
    : null;

  return {
    data,
    isLoading: publicQuery.isLoading && !publicQuery.data,
    isPositionLoading: Boolean(walletKey && publicQuery.data && positionQuery.isLoading),
    isValidating: publicQuery.isValidating || positionQuery.isValidating,
    error: publicQuery.error || positionQuery.error,
    positionError: positionQuery.error,
    hasPositionData: positionQuery.data !== undefined,
    mutate: () => Promise.all([publicQuery.mutate(), positionQuery.mutate()]),
  };
}
