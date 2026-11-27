import { Link, useLocation } from "react-router-dom";
import WalletButton from "./WalletButton";
import NetworkSwitcher from "./NetworkSwitcher";
import NotificationBell from "./NotificationBell";
import { useNetwork } from "../hooks/useNetwork";
import { NETWORKS } from "../lib/network";
import { isAdminRoute, isPoolsRoute } from "../lib/navigation";

export default function Layout({ children }: { children: React.ReactNode }) {
  const { network } = useNetwork();
  const { pathname } = useLocation();
  const navBase = "inline-flex h-9 items-center border-b-2 px-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
  const navActive = "border-primary font-medium text-foreground";
  const navIdle = "border-transparent text-muted-foreground hover:text-foreground";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-50 border-b border-border bg-surface">
        <div className="mx-auto grid max-w-page grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6 lg:flex lg:min-h-16 lg:gap-6 lg:px-8 lg:py-0">
          <Link to="/" className="col-start-1 row-start-1 min-w-0 whitespace-nowrap text-[15px] font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-base">
            Solana Staking
          </Link>
          <nav aria-label="主导航" className="col-start-1 row-start-2 flex items-center gap-4 sm:gap-5">
            <Link to="/" aria-current={isPoolsRoute(pathname) ? "page" : undefined} className={`${navBase} ${isPoolsRoute(pathname) ? navActive : navIdle}`}>
              质押池
            </Link>
            <Link to="/admin" aria-current={isAdminRoute(pathname) ? "page" : undefined} className={`${navBase} ${isAdminRoute(pathname) ? navActive : navIdle}`}>
              管理后台
            </Link>
          </nav>
          <div className="col-start-2 row-start-2 flex items-center justify-end gap-2 lg:ml-auto">
            <NetworkSwitcher />
            <NotificationBell />
          </div>
          <div className="col-start-2 row-start-1 min-w-0 justify-self-end lg:flex-none">
            <WalletButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-page flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">{children}</main>

      <footer className="border-t border-border py-4 text-center text-xs text-muted-foreground">
        Solana Staking · {NETWORKS[network].label}
      </footer>
    </div>
  );
}
