/**
 * 应用入口文件
 *
 * Provider 嵌套顺序（由外到内）：
 * 1. React.StrictMode
 * 2. NetworkProvider — 网络状态管理（Localnet / Devnet 切换）
 * 3. ConnectionProvider — Solana RPC 连接（key=network 强制重新挂载）
 * 4. WalletProvider — 钱包适配器
 * 5. WalletModalProvider — 钱包选择弹窗
 * 6. BrowserRouter — 路由
 * 7. App + Toaster
 *
 * 网络切换机制：
 * - NetworkProvider 提供当前网络和 endpoint
 * - ConnectionProvider 的 key={endpoint} 确保切换时重新挂载
 * - 切换后钱包需要重新连接（autoConnect 会尝试重连）
 */
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import { Toaster } from "react-hot-toast";
import { NetworkProvider, useNetwork } from "./hooks/useNetwork";
import { NotificationProvider } from "./contexts/NotificationContext";
import App from "./App";
import { ConfirmActionProvider } from "./components/ui/ConfirmAction";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./index.css";

const wallets = [new PhantomWalletAdapter(), new SolflareWalletAdapter()];

/**
 * AppWithProviders — 内部组件，使用 useNetwork 获取 endpoint
 *
 * 需要单独拆出来，因为 useNetwork 依赖 NetworkProvider 的 Context。
 * ConnectionProvider 使用 key={endpoint} 确保网络切换时重新挂载。
 */
function AppWithProviders() {
  const { endpoint } = useNetwork();

  return (
    <ConnectionProvider endpoint={endpoint} key={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <NotificationProvider>
            <BrowserRouter>
              <ConfirmActionProvider>
                <App />
              </ConfirmActionProvider>
              <Toaster
                position="bottom-right"
                toastOptions={{
                  style: {
                    background: "oklch(0.96 0.005 260)",
                    color: "oklch(0.22 0.02 260)",
                    border: "1px solid oklch(0.85 0.01 260)",
                  },
                }}
              />
            </BrowserRouter>
          </NotificationProvider>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <NetworkProvider>
      <AppWithProviders />
    </NetworkProvider>
  </React.StrictMode>,
);
