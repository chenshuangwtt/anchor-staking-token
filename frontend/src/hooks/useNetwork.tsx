/**
 * useNetwork Hook + NetworkProvider
 *
 * 管理当前网络状态（Localnet / Devnet）。
 *
 * 切换网络时 ConnectionProvider 需要重新挂载（通过 key 属性），
 * 否则旧的 RPC 连接不会断开。
 *
 * 优先级：localStorage > 环境变量 VITE_SOL_NETWORK > 默认 localnet
 */
import { createContext, useContext, useState, useCallback, type ReactNode } from "react";
import { NETWORKS, getDefaultNetwork, type NetworkType } from "../lib/network";

interface NetworkContextType {
  network: NetworkType;
  endpoint: string;
  setNetwork: (n: NetworkType) => void;
}

const NetworkContext = createContext<NetworkContextType>({
  network: "localnet",
  endpoint: NETWORKS.localnet.endpoint,
  setNetwork: () => {},
});

/** 从 localStorage 或环境变量读取初始网络 */
function getInitialNetwork(): NetworkType {
  const saved = localStorage.getItem("solana-network") as NetworkType | null;
  if (saved && NETWORKS[saved]) return saved;
  return getDefaultNetwork();
}

export function NetworkProvider({ children }: { children: ReactNode }) {
  const [network, setNetworkState] = useState<NetworkType>(getInitialNetwork);

  const setNetwork = useCallback((n: NetworkType) => {
    setNetworkState(n);
    localStorage.setItem("solana-network", n);
  }, []);

  return (
    <NetworkContext.Provider
      value={{
        network,
        endpoint: NETWORKS[network].endpoint,
        setNetwork,
      }}
    >
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetwork() {
  return useContext(NetworkContext);
}
