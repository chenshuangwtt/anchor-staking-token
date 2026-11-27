import { useCallback, useMemo } from "react";
import useSWRInfinite from "swr/infinite";
import type { PublicKey } from "@solana/web3.js";
import { useReadOnlyProgram } from "./useReadOnlyProgram";
import { QUERY_POLICY } from "../lib/queryPolicy";
import {
  createHistoryCache,
  fetchHistoryPage,
  historyPageKey,
  type HistoryPage,
} from "../lib/transactionHistory";

export function useTransactionHistory(pool: PublicKey) {
  const { program, connection } = useReadOnlyProgram();
  const endpoint = connection.rpcEndpoint;
  const poolKey = pool.toBase58();
  const cache = useMemo(createHistoryCache, [endpoint]);

  const getKey = useCallback(
    (index: number, previous: HistoryPage | null) =>
      historyPageKey(endpoint, poolKey, index, previous),
    [endpoint, poolKey],
  );
  const fetcher = useCallback(
    (key: string) => {
      const before = key.slice(`staking:history:${endpoint}:${poolKey}:`.length);
      return fetchHistoryPage(
        connection,
        pool,
        (base64) => program.coder.events.decode(base64),
        before === "latest" ? undefined : before,
        cache,
      );
    },
    [connection, pool, program, endpoint, poolKey, cache],
  );
  const { data, isLoading, isValidating, error, mutate, setSize } = useSWRInfinite<HistoryPage>(
    getKey,
    fetcher,
    { ...QUERY_POLICY.history, persistSize: false, revalidateAll: true },
  );
  const hasMore = data?.[data.length - 1]?.hasMore ?? false;
  const loadMore = useCallback(() => {
    if (hasMore && !isValidating) void setSize((size) => size + 1);
  }, [hasMore, isValidating, setSize]);
  const reset = useCallback(() => {
    void setSize(1).then(() => mutate());
  }, [setSize, mutate]);

  return {
    pages: data ?? [],
    isLoading,
    isValidating,
    error,
    hasMore,
    loadMore,
    reset,
    refresh: mutate,
  };
}
