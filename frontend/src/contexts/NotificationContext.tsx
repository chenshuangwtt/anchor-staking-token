import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { EventType } from "../types";

export interface NotificationItem {
  id: string;
  read: boolean;
  timestamp: number;
  signature: string;
  slot: number;
  blockTime: number | null;
  eventType: EventType;
  eventData: Record<string, any>;
  fee: number;
  success: boolean;
}

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  addNotification(record: Omit<NotificationItem, "id" | "read" | "timestamp">): void;
  markAsRead(id: string): void;
  markAllAsRead(): void;
  clearAll(): void;
}

const NotificationContext = createContext<NotificationContextType>({
  notifications: [],
  unreadCount: 0,
  addNotification: () => {},
  markAsRead: () => {},
  markAllAsRead: () => {},
  clearAll: () => {},
});

const MAX_NOTIFICATIONS = 50;

function getStorageKey(pubkey: string): string {
  return `notifications-${pubkey}`;
}

function loadFromStorage(pubkey: string): NotificationItem[] {
  try {
    const raw = localStorage.getItem(getStorageKey(pubkey));
    if (!raw) return [];
    return JSON.parse(raw) as NotificationItem[];
  } catch {
    return [];
  }
}

function saveToStorage(pubkey: string, items: NotificationItem[]) {
  try {
    localStorage.setItem(getStorageKey(pubkey), JSON.stringify(items));
  } catch {
    // localStorage full or unavailable
  }
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { publicKey } = useWallet();
  const walletKey = publicKey?.toBase58() ?? null;
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const seenIdsRef = useRef(new Set<string>());

  // 钱包切换时从 localStorage 加载
  useEffect(() => {
    if (!walletKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setNotifications([]);
      seenIdsRef.current.clear();
      return;
    }
    const stored = loadFromStorage(walletKey);
    setNotifications(stored);
    seenIdsRef.current = new Set(stored.map((n) => n.id));
  }, [walletKey]);

  const addNotification = useCallback(
    (record: Omit<NotificationItem, "id" | "read" | "timestamp">) => {
      if (!walletKey) return;

      const id = `${record.signature}-${record.eventType}-${record.blockTime ?? Date.now()}`;
      if (seenIdsRef.current.has(id)) return;

      const item: NotificationItem = {
        ...record,
        id,
        read: false,
        timestamp: Date.now(),
      };

      seenIdsRef.current.add(id);
      setNotifications((prev) => {
        const next = [item, ...prev].slice(0, MAX_NOTIFICATIONS);
        saveToStorage(walletKey, next);
        return next;
      });
    },
    [walletKey],
  );

  const markAsRead = useCallback(
    (id: string) => {
      if (!walletKey) return;
      setNotifications((prev) => {
        const next = prev.map((n) => (n.id === id ? { ...n, read: true } : n));
        saveToStorage(walletKey, next);
        return next;
      });
    },
    [walletKey],
  );

  const markAllAsRead = useCallback(() => {
    if (!walletKey) return;
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }));
      saveToStorage(walletKey, next);
      return next;
    });
  }, [walletKey]);

  const clearAll = useCallback(() => {
    if (!walletKey) return;
    setNotifications([]);
    seenIdsRef.current.clear();
    localStorage.removeItem(getStorageKey(walletKey));
  }, [walletKey]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <NotificationContext.Provider
      value={{ notifications, unreadCount, addNotification, markAsRead, markAllAsRead, clearAll }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotification() {
  return useContext(NotificationContext);
}
