import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { shortenAddress } from "../lib/format";
import toast from "react-hot-toast";

export default function CopyAddress({
  pubkey,
  chars = 4,
  className = "",
}: {
  pubkey: PublicKey;
  chars?: number;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(pubkey.toBase58());
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("复制地址失败，请检查浏览器剪贴板权限");
    }
  };

  return (
    <span className={`inline-flex min-w-0 items-center gap-1 ${className}`}>
      <span className="min-w-0 truncate font-mono" title={pubkey.toBase58()}>{shortenAddress(pubkey, chars)}</span>
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title={copied ? "已复制" : "复制地址"}
        aria-label={copied ? "地址已复制" : `复制地址 ${pubkey.toBase58()}`}
      >
        {copied ? (
          <svg
            className="h-4 w-4 text-success"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        ) : (
          <svg
            className="h-4 w-4"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
            <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
          </svg>
        )}
      </button>
    </span>
  );
}
