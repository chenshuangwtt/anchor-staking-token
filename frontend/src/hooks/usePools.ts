import { useMemo, useRef } from "react";
import useSWR from "swr";
import { useReadOnlyProgram } from "./useReadOnlyProgram";
import { fetchPoolCreationSlots, fetchPoolStates, fetchPoolsFromStates, rpcTokenReader, summarizePoolStates, type PoolsSnapshot } from "../lib/poolQueries";
import { sortPoolsByCreation } from "../lib/poolCreationOrder";
import { queryKeys } from "../lib/queryKeys";
import { QUERY_POLICY } from "../lib/queryPolicy";

/** 首屏 PoolState、奖励账本与不可变创建 Slot 独立加载，避免慢查询阻塞卡片。 */
export function usePools() {
  const { program, connection } = useReadOnlyProgram();
  const reader = useMemo(() => rpcTokenReader(connection), [connection]);
  const endpoint = connection.rpcEndpoint;
  const states = useSWR(
    queryKeys.pools(endpoint),
    () => fetchPoolStates(program, connection),
    QUERY_POLICY.pools,
  );
  const poolSet = states.data?.pools.map(({ publicKey, account }) =>
    `${publicKey.toBase58()}:${account.rewardCount ?? account.reward_count}`,
  ).sort().join(",");
  const details = useSWR(
    states.data?.pools.length ? queryKeys.poolDetails(endpoint, poolSet!) : null,
    () => fetchPoolsFromStates(program, reader, connection, states.data!),
    QUERY_POLICY.pools,
  );
  const previousDetails = useRef<{ endpoint: string; value: PoolsSnapshot } | null>(null);
  if (details.data) previousDetails.current = { endpoint, value: details.data };
  const visibleDetails = details.data ?? (previousDetails.current?.endpoint === endpoint ? previousDetails.current.value : undefined);
  const slotSet = details.data?.pools.map((pool) => pool.pubkey.toBase58()).sort().join(",");
  const slots = useSWR(
    slotSet ? queryKeys.poolSlots(endpoint, slotSet) : null,
    () => fetchPoolCreationSlots(program, connection, details.data!.pools.map((pool) => pool.pubkey)),
    { dedupingInterval: 10_000, revalidateOnFocus: false, refreshInterval: 0 },
  );
  const previousSlots = useRef<{ endpoint: string; value: Map<string, number | null> } | null>(null);
  if (slots.data) previousSlots.current = { endpoint, value: slots.data };
  const visibleSlots = slots.data ?? (previousSlots.current?.endpoint === endpoint ? previousSlots.current.value : undefined);
  const detailsByPool = new Map(visibleDetails?.pools.map((pool) => [pool.pubkey.toBase58(), pool]) ?? []);
  const unsupportedKeys = new Set(visibleDetails?.unsupportedPools.map((pool) => pool.toBase58()) ?? []);
  const unavailableKeys = new Set(visibleDetails?.unavailablePools.map(({ pool }) => pool.toBase58()) ?? []);
  const pools = sortPoolsByCreation(
    (states.data ? summarizePoolStates(states.data) : [])
      .filter((pool) => !unsupportedKeys.has(pool.pubkey.toBase58()) && !unavailableKeys.has(pool.pubkey.toBase58()))
      .map((pool) => ({ ...pool, createdSlot: visibleSlots?.get(pool.pubkey.toBase58()) ?? undefined })),
  );
  for (const pool of pools) {
    const key = pool.pubkey.toBase58();
    if (detailsByPool.get(key)?.rewardCount !== pool.rewardCount) detailsByPool.delete(key);
  }

  return {
    pools,
    detailsByPool,
    unsupportedPools: [...(states.data?.legacyPools ?? []), ...(visibleDetails?.unsupportedPools ?? []).filter(
      (pool) => !states.data?.legacyPools.some((legacy) => legacy.equals(pool)),
    )],
    unavailablePools: visibleDetails?.unavailablePools ?? [],
    hasLoaded: states.data !== undefined,
    isLoading: states.isLoading,
    isValidating: states.isValidating || details.isValidating || slots.isValidating,
    mutate: async () => {
      const next = await states.mutate();
      const nextSet = next?.pools.map(({ publicKey, account }) =>
        `${publicKey.toBase58()}:${account.rewardCount ?? account.reward_count}`,
      ).sort().join(",");
      // 池集合改变时，新详情 key 会自行加载，避免旧集合再扫一次 RewardConfig。
      if (nextSet === poolSet) await details.mutate();
    },
    error: states.error || details.error,
  };
}
