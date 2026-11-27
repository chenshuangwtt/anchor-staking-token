import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";

export default function WalletButton() {
  // 只给原钱包适配器按钮换肤，连接状态和弹窗仍由适配器管理。
  return <WalletMultiButton className="staking-wallet-button" />;
}
