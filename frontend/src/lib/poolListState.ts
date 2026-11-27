export type PoolListState = "loading" | "error" | "empty" | "unsupported" | "ready" | "stale";

/** 只有成功查询且确实无账户时才显示空状态。 */
export function poolListState(
  hasLoaded: boolean,
  count: number,
  error: unknown,
  unsupportedCount = 0,
): PoolListState {
  if (error) return count > 0 && hasLoaded ? "stale" : "error";
  if (!hasLoaded) return "loading";
  if (count > 0) return "ready";
  return unsupportedCount > 0 ? "unsupported" : "empty";
}
