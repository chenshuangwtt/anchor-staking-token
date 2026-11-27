const U64_MAX = (1n << 64n) - 1n;

/** 解析链上原始整数。费率的单位是全池每秒释放的奖励最小单位，不再乘 Mint 精度。 */
export function parseRawU64(value: string, allowZero = true): string {
  const input = value.trim();
  if (!/^\d+$/.test(input)) throw new Error("请输入非负整数，不支持小数或科学计数法");
  const raw = BigInt(input);
  if (!allowZero && raw === 0n) throw new Error("数量必须大于 0");
  if (raw > U64_MAX) throw new Error("数值超过链上 u64 上限");
  return raw.toString();
}

/** 按指定 Mint 的 decimals 精确转成 SPL Token 最小单位。 */
export function parseTokenAmountRaw(value: string, decimals: number, allowZero = false): string {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new Error("Token decimals 无效");
  }
  const input = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(input)) {
    throw new Error("请输入非负十进制金额，不支持科学计数法");
  }
  const [whole, fraction = ""] = input.split(".");
  if (fraction.length > decimals) {
    throw new Error(`金额最多支持 ${decimals} 位小数`);
  }
  const raw = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
  if (!allowZero && raw === 0n) throw new Error("数量必须大于 0");
  if (raw > U64_MAX) throw new Error("金额超过链上 u64 上限");
  return raw.toString();
}

/** 只用于最终确实接受 JS number 的安全整数参数，如 Mint decimals、锁仓秒数。 */
export function parseBoundedInteger(value: string, min: number, max: number): number {
  const raw = parseRawU64(value);
  const parsed = BigInt(raw);
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || parsed < BigInt(min) || parsed > BigInt(max)) {
    throw new Error(`请输入 ${min} 至 ${max} 之间的整数`);
  }
  return Number(parsed);
}
