import useSWR from "swr";
import { useNetwork } from "./useNetwork";

/**
 * Pyth Hermes 价格预言机
 *
 * - 已知 token（SOL/USDC/USDT）自动查 Pyth 真实价格
 * - 自定义 token（devnet/localnet 空气币）默认 $1，让 UI 正常显示 USD
 * - 支持 localStorage 手动绑定 Pyth feed ID
 *
 * 这样本地测试不需要 mock 任何东西，所有 token 都有价格。
 */

// ── 已知 token 的 Pyth feed ID ──────────────────────────────────
const KNOWN_FEEDS: Record<string, string> = {
  So11111111111111111111111111111111111111112:
    "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", // SOL/USD
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v:
    "eaa020c61cc479712813461ce153894a96a6c00b21ed0cfc2798d1f9a9e9c94a", // USDC/USD
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB:
    "2ba1814416e50484260a372b63033130376162626361636335303635623334", // USDT/USD
};

// ── 环境变量 VITE_PYTH_FEED_<MINT>=<feedId> ─────────────────────
function loadEnvFeeds(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, val] of Object.entries(import.meta.env)) {
    if (key.startsWith("VITE_PYTH_FEED_") && val) {
      env[key.replace("VITE_PYTH_FEED_", "")] = val as string;
    }
  }
  return env;
}

// ── localStorage 自定义映射 ──────────────────────────────────────
const LS_KEY = "pyth-custom-feeds";

function loadCustomFeeds(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function setCustomPythFeed(mint: string, feedId: string) {
  const feeds = loadCustomFeeds();
  feeds[mint] = feedId;
  localStorage.setItem(LS_KEY, JSON.stringify(feeds));
}

export function removeCustomPythFeed(mint: string) {
  const feeds = loadCustomFeeds();
  delete feeds[mint];
  localStorage.setItem(LS_KEY, JSON.stringify(feeds));
}

export function getCustomPythFeeds(): Record<string, string> {
  return loadCustomFeeds();
}

// ── 合并所有映射 ────────────────────────────────────────────────
function getAllFeeds(): Record<string, string> {
  return { ...KNOWN_FEEDS, ...loadEnvFeeds(), ...loadCustomFeeds() };
}

// ── Pyth API 类型 ───────────────────────────────────────────────
interface PythPriceEntry {
  id: string;
  price: {
    price: string;
    conf: string;
    expo: number;
    publish_time: number;
  };
}

/** 测试环境默认价格（本地空气币按 $1 算） */
const DEV_DEFAULT_PRICE = 1;

/** 从 Pyth Hermes 获取 token USD 价格 */
export function usePrices(mintAddresses: string[]) {
  const { network } = useNetwork();
  const isDev = network === "localnet" || network === "devnet";

  const sortedMints = [...new Set(mintAddresses)].sort();
  const key = sortedMints.length > 0 ? `pyth-prices-${network}-${sortedMints.join(",")}` : null;

  return useSWR<Map<string, number | null>>(
    key,
    async () => {
      const result = new Map<string, number | null>();
      const allFeeds = getAllFeeds();

      // 先把所有 mint 设为默认值（dev 环境给 $1，主网给 null）
      for (const mint of sortedMints) {
        result.set(mint, isDev ? DEV_DEFAULT_PRICE : null);
      }

      // 收集有 Pyth feed ID 的 mint，去查真实价格
      const feedIdToMint = new Map<string, string>();
      for (const mint of sortedMints) {
        const feedId = allFeeds[mint];
        if (feedId) feedIdToMint.set(feedId, mint);
      }

      if (feedIdToMint.size === 0) return result;

      try {
        const feedIds = [...feedIdToMint.keys()];
        const params = feedIds.map((id) => `ids[]=${id}`).join("&");
        const res = await fetch(`https://hermes.pyth.network/api/latest_price_feeds?${params}`);
        if (!res.ok) return result;

        const entries: PythPriceEntry[] = await res.json();
        for (const entry of entries) {
          const mint = feedIdToMint.get(entry.id);
          if (!mint) continue;
          const val = Number(entry.price.price) * 10 ** entry.price.expo;
          if (Number.isFinite(val) && val > 0) result.set(mint, val);
        }
      } catch {
        // 网络错误，保留默认值
      }

      return result;
    },
    {
      refreshInterval: 60_000,
      revalidateOnFocus: false,
      dedupingInterval: 30_000,
    },
  );
}
