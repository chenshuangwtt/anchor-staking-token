/** SWR 按 key 共享结果；隐藏或离线时不做兜底轮询，重新聚焦时校验。 */
const COMMON = {
  dedupingInterval: 10_000,
  refreshWhenHidden: false,
  refreshWhenOffline: false,
  revalidateOnFocus: true,
  errorRetryCount: 1,
} as const;

export const QUERY_POLICY = {
  pools: { ...COMMON, refreshInterval: 60_000 },
  detail: { ...COMMON, refreshInterval: 30_000 },
  history: { ...COMMON, refreshInterval: 60_000 },
} as const;
