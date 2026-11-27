const U64_MAX = (1n << 64n) - 1n;
const SCALE = 1_000_000_000_000n;

// 链上费率是整个池子每秒释放的 reward token 最小单位。
export function parseRewardRate(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const rate = BigInt(trimmed);
  return rate <= U64_MAX ? rate.toString() : null;
}

// 按链上累计索引的整数截断顺序估算单次时间段的用户奖励。
export function estimateRewardRaw(
  rate: bigint,
  userShares: bigint | null,
  totalShares: bigint,
  seconds: bigint,
): bigint | null {
  if (
    userShares === null ||
    userShares < 0n ||
    totalShares <= 0n ||
    seconds < 0n ||
    rate < 0n ||
    userShares > totalShares
  )
    return null;
  const indexIncrease = (rate * seconds * SCALE) / totalShares;
  return (userShares * indexIncrease) / SCALE;
}

export function formatRawTokenAmount(raw: bigint, decimals: number): string {
  const unit = 10n ** BigInt(decimals);
  const fraction = (raw % unit).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${raw / unit}${fraction ? `.${fraction}` : ""}`;
}
