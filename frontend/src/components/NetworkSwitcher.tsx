import { useNetwork } from "../hooks/useNetwork";
import { NETWORKS, type NetworkType } from "../lib/network";

export default function NetworkSwitcher() {
  const { network, setNetwork } = useNetwork();

  const toggle = () => {
    const next: NetworkType = network === "localnet" ? "devnet" : "localnet";
    setNetwork(next);
    window.location.reload();
  };

  return (
    <button
      type="button"
      onClick={toggle}
      className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-control border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      aria-label={`当前网络 ${NETWORKS[network].label}，点击切换网络`}
      title={`当前: ${NETWORKS[network].endpoint}\n点击切换`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" />
      {NETWORKS[network].label}
    </button>
  );
}
