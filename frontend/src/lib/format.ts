/**
 * 格式化工具函数
 *
 * 用于将链上数据（公钥、大数、时间戳等）转换为用户友好的显示文本。
 * 所有 UI 组件中涉及数据展示的地方都应通过这些函数处理。
 */
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

/**
 * 截断公钥显示
 * 例如 "GLfdPMTj...38jK"，默认保留前后各 4 个字符。
 *
 * @param pubkey - Solana 公钥
 * @param chars - 前后保留的字符数
 * @returns 截断后的字符串
 */
export function shortenAddress(pubkey: PublicKey, chars = 4): string {
  const s = pubkey.toBase58();
  return `${s.slice(0, chars)}...${s.slice(-chars)}`;
}

/**
 * 格式化金额
 * 将链上的原始数值（最小单位）转换为带小数位的可读数字。
 *
 * @param amount - 链上原始金额（BN / bigint / number）
 * @param decimals - token 的小数位数（默认 6）
 * @returns 格式化后的字符串，带千分位分隔符
 */
export function formatAmount(amount: BN | bigint | number, decimals = 6): string {
  const n = Number(amount);
  if (decimals === 0) return n.toLocaleString();
  return (n / 10 ** decimals).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

/**
 * 格式化时间长度
 * 将秒数转换为 "Xh Xm Xs" 的可读格式。
 * 用于显示冷却期剩余时间、锁仓时长等。
 *
 * @param seconds - 秒数
 * @returns 格式化后的时间字符串
 */
export function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0s";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  if (s > 0 || parts.length === 0) parts.push(`${s}s`);
  return parts.join(" ");
}

/**
 * 格式化 Unix 时间戳
 * 将链上的 unix_timestamp（秒）转换为本地化的日期时间字符串。
 *
 * @param ts - Unix 时间戳（秒）
 * @returns 本地化的日期时间字符串
 */
export function formatTimestamp(ts: number): string {
  return new Date(ts * 1000).toLocaleString();
}

const SECONDS_PER_YEAR = 365 * 86400;

export function shortenSignature(sig: string, chars = 8): string {
  return `${sig.slice(0, chars)}...${sig.slice(-chars)}`;
}

/**
 * 计算 APR 百分比
 * 固定全池释放模型：年奖励价值 / 当前总质押价值。
 * 不同 mint 且缺少任一价格时，不能把 token 数量之比当作美元 APR。
 */
export function computeApr(
  rewardRatePerSecond: BN | number,
  totalStaked: BN | number,
  rateDecimals = 0,
  options?: {
    rewardPrice?: number | null;
    stakingPrice?: number | null;
    stakingDecimals?: number;
    sameMint?: boolean;
  },
): string {
  const rate = Number(rewardRatePerSecond);
  const staked = Number(totalStaked);
  if (staked <= 0 || rate <= 0) return "N/A";
  const rateHuman = rate / 10 ** rateDecimals;
  const stakedHuman = staked / 10 ** (options?.stakingDecimals ?? rateDecimals);
  const rewardPrice = options?.rewardPrice ?? null;
  const stakingPrice = options?.stakingPrice ?? null;
  let apr: number;
  if (rewardPrice != null && rewardPrice > 0 && stakingPrice != null && stakingPrice > 0) {
    apr = ((rateHuman * SECONDS_PER_YEAR * rewardPrice) / (stakedHuman * stakingPrice)) * 100;
  } else {
    if (!options?.sameMint) return "N/A";
    apr = ((rateHuman * SECONDS_PER_YEAR) / stakedHuman) * 100;
  }
  return `${apr.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
}

/**
 * 计算 USD 计价的年化奖励价值（单 token）
 * 返回 null 当价格不可用时。
 */
export function computeRewardValuePerYear(
  rewardRatePerSecond: BN | number,
  totalStaked: BN | number,
  rateDecimals: number,
  rewardPrice: number | null,
): number | null {
  if (rewardPrice == null) return null;
  const rate = Number(rewardRatePerSecond);
  const staked = Number(totalStaked);
  if (staked <= 0 || rate <= 0) return null;
  const rateHuman = rateDecimals > 0 ? rate / 10 ** rateDecimals : rate;
  return (rateHuman * SECONDS_PER_YEAR * rewardPrice) / staked;
}

/**
 * 格式化 USD 金额
 */
export function formatUsd(value: number | null): string {
  if (value == null) return "N/A";
  return `$${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * 格式化 token 金额 + USD 等值
 * 例如 "1,000.00 ($5,230.00)" 或仅 "1,000.00"（价格不可用时）
 */
export function formatTokenUsd(
  amount: BN | bigint | number,
  decimals: number,
  price: number | null,
): string {
  const human = Number(amount) / (decimals > 0 ? 10 ** decimals : 1);
  const tokenStr = human.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: Math.min(decimals, 6),
  });
  if (price == null) return tokenStr;
  const usd = human * price;
  return `${tokenStr} (${formatUsd(usd)})`;
}
