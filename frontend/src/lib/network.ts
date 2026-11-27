/**
 * 网络配置
 *
 * 支持在 Localnet 和 Devnet 之间切换。
 * 每个网络对应不同的 RPC 地址和 Explorer 浏览器。
 *
 * 使用方式：
 * - 本地开发：pnpm dev:local（使用 .env.local）
 * - Devnet 测试：pnpm dev:devnet（使用 .env.devnet）
 * - 运行时切换：点击顶栏的网络切换按钮
 */

// 网络类型
export type NetworkType = "localnet" | "devnet";

// 网络配置
export const NETWORKS: Record<NetworkType, { label: string; endpoint: string; explorer: string }> =
  {
    localnet: {
      label: "Localnet",
      endpoint: "http://localhost:8899",
      explorer: "http://localhost:3000", // 本地浏览器（如有）
    },
    devnet: {
      label: "Devnet",
      endpoint: "https://api.devnet.solana.com",
      explorer: "https://explorer.solana.com/?cluster=devnet",
    },
  };

export function getExplorerTxUrl(signature: string, network: NetworkType): string {
  if (network === "devnet") {
    return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
  }
  return `http://localhost:3000/tx/${signature}`;
}

// 默认网络：从环境变量读取，未设置则为 localnet
export function getDefaultNetwork(): NetworkType {
  const env = import.meta.env.VITE_SOL_NETWORK;
  if (env === "devnet") return "devnet";
  return "localnet";
}
