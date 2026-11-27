import { useState, useRef, useEffect } from "react";
import { useNotification } from "../contexts/NotificationContext";
import { useNetwork } from "../hooks/useNetwork";
import { useWallet } from "@solana/wallet-adapter-react";
import { shortenSignature } from "../lib/format";
import { getExplorerTxUrl } from "../lib/network";
import type { EventType } from "../types";
import { EVENT_LABELS } from "../lib/eventLabels";

const EVENT_COLORS: Record<EventType, string> = {
  stake: "bg-green-100 text-green-700",
  unstake: "bg-yellow-100 text-yellow-700",
  claim: "bg-blue-100 text-blue-700",
  emergencyWithdraw: "bg-red-100 text-red-700",
  fundRewardVault: "bg-purple-100 text-purple-700",
  rewardRateUpdated: "bg-gray-100 text-gray-600",
  poolPaused: "bg-red-100 text-red-700",
  poolUnpaused: "bg-green-100 text-green-700",
  adminTransferProposed: "bg-gray-100 text-gray-600",
  adminTransferred: "bg-gray-100 text-gray-600",
  poolClosed: "bg-red-100 text-red-700",
  poolClosing: "bg-red-100 text-red-700",
  userRewardEntryClosed: "bg-gray-100 text-gray-700",
  userStakeClosed: "bg-gray-100 text-gray-700",
  rewardWithdrawn: "bg-yellow-100 text-yellow-700",
  poolInitialized: "bg-green-100 text-green-700",
  rewardAdded: "bg-purple-100 text-purple-700",
  rewardRemoved: "bg-red-100 text-red-700",
};

function relativeTime(ts: number): string {
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 60) return "刚刚";
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return `${Math.floor(diff / 86400)} 天前`;
}

export default function NotificationBell() {
  const { publicKey } = useWallet();
  const { notifications, unreadCount, markAsRead, markAllAsRead, clearAll } = useNotification();
  const { network } = useNetwork();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // 点击外部关闭
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // 未连接钱包时隐藏
  if (!publicKey) return null;

  return (
    <div ref={ref} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-label="通知"
        aria-expanded={open}
        aria-controls="staking-notifications"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-control border border-border bg-surface text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        title="通知"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="h-5 w-5"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-xs font-medium text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div id="staking-notifications" role="region" aria-label="通知列表" className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-2rem)] max-h-96 bg-surface border border-border rounded-surface shadow-popover z-[70] flex flex-col">
          {/* 头部 */}
          <div className="flex items-center justify-between px-4 py-2 border-b border-gray-200">
            <span className="text-sm font-medium text-gray-700">通知</span>
            <div className="flex gap-2">
              {unreadCount > 0 && (
                <button
                  onClick={markAllAsRead}
                  className="text-xs text-indigo-600 hover:text-indigo-800"
                >
                  全部标记已读
                </button>
              )}
              {notifications.length > 0 && (
                <button onClick={clearAll} className="text-xs text-gray-400 hover:text-gray-600">
                  清空
                </button>
              )}
            </div>
          </div>

          {/* 列表 */}
          <div className="overflow-y-auto flex-1 max-h-80">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-gray-400">暂无通知</div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => markAsRead(n.id)}
                  className={`px-4 py-3 border-b border-gray-100 cursor-pointer hover:bg-gray-50 transition-colors ${
                    !n.read ? "bg-indigo-50" : ""
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span
                      className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${
                        EVENT_COLORS[n.eventType]
                      }`}
                    >
                      {EVENT_LABELS[n.eventType]}
                    </span>
                    <span className="text-xs text-gray-400">{relativeTime(n.timestamp)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-gray-500">
                      {shortenSignature(n.signature, 6)}
                    </span>
                    <a
                      href={getExplorerTxUrl(n.signature, network as any)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-blue-500 hover:underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      浏览交易
                    </a>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
