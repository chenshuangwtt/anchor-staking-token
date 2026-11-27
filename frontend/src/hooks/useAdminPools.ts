import { useMemo } from "react";
import useSWR from "swr";
import { PublicKey } from "@solana/web3.js";
import { useReadOnlyProgram } from "./useReadOnlyProgram";
import { fetchAdminPoolSummaries, fetchPoolPublic, rpcTokenReader } from "../lib/poolQueries";
import { queryKeys } from "../lib/queryKeys";
import { QUERY_POLICY } from "../lib/queryPolicy";

/** Admin 摘要与选中池详情分开缓存；详情与 Pool Detail 共用同一个公开数据 key。 */
export function useAdminPools(selectedPool: string) {
  const { program, connection } = useReadOnlyProgram();
  const reader = useMemo(() => rpcTokenReader(connection), [connection]);
  const endpoint = connection.rpcEndpoint;
  const summary = useSWR(
    queryKeys.adminPools(endpoint, program.programId.toBase58()),
    () => fetchAdminPoolSummaries(program, connection),
    QUERY_POLICY.pools,
  );
  const isListed = Boolean(selectedPool && summary.data?.pools.some((pool) => pool.pubkey.toBase58() === selectedPool));
  const detail = useSWR(
    isListed ? queryKeys.pool(endpoint, selectedPool) : null,
    () => fetchPoolPublic(program, reader, new PublicKey(selectedPool), connection),
    QUERY_POLICY.detail,
  );
  const selected = detail.data?.pool.pubkey.toBase58() === selectedPool ? detail.data.pool : null;

  return {
    endpoint,
    pools: summary.data?.pools ?? [],
    unsupportedPools: summary.data?.unsupportedPools ?? [],
    hasLoaded: summary.data !== undefined,
    isLoading: summary.isLoading,
    error: summary.error,
    mutate: summary.mutate,
    pool: isListed ? selected : null,
    isDetailLoading: isListed && detail.isLoading && !selected,
    detailError: isListed ? detail.error : null,
    mutateDetail: detail.mutate,
  };
}
