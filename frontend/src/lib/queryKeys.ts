const PREFIX = "staking";

export const queryKeys = {
  pools: (endpoint: string) => `${PREFIX}:pool-states:${endpoint}`,
  poolDetails: (endpoint: string, poolSet: string) => `${PREFIX}:pool-details:${endpoint}:${poolSet}`,
  poolSlots: (endpoint: string, poolSet: string) => `${PREFIX}:pool-slots:${endpoint}:${poolSet}`,
  adminPools: (endpoint: string, programId: string) => `${PREFIX}:admin-pools:${endpoint}:${programId}`,
  pool: (endpoint: string, pool: string) => `${PREFIX}:pool:${endpoint}:${pool}`,
  position: (endpoint: string, pool: string, wallet: string, rewardSet = "") =>
    `${PREFIX}:position:${endpoint}:${pool}:${wallet}:${rewardSet}`,
  history: (endpoint: string, pool: string, before = "latest") =>
    `${PREFIX}:history:${endpoint}:${pool}:${before}`,
};

export function isAffectedQuery(
  key: unknown,
  endpoint: string,
  pool?: string,
  wallet?: string,
): boolean {
  if (typeof key !== "string") return false;
  const normalizedKey = key.startsWith("$inf$") ? key.slice(5) : key;
  const detailPrefix = `${PREFIX}:pool-details:${endpoint}:`;
  const matchingDetails = normalizedKey.startsWith(detailPrefix) &&
    (pool == null || normalizedKey.slice(detailPrefix.length).split(",").some((entry) => entry.startsWith(`${pool}:`)));
  return (
    normalizedKey === queryKeys.pools(endpoint) ||
    matchingDetails ||
    normalizedKey.startsWith(`${PREFIX}:admin-pools:${endpoint}:`) ||
    (pool != null && normalizedKey === queryKeys.pool(endpoint, pool)) ||
    (pool != null &&
      wallet != null &&
      normalizedKey.startsWith(`${PREFIX}:position:${endpoint}:${pool}:${wallet}:`)) ||
    (pool != null &&
      key.startsWith("$inf$") &&
      normalizedKey.startsWith(`${PREFIX}:history:${endpoint}:${pool}:`))
  );
}
