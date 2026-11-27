import { useEffect, useRef } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useProgram } from "./useProgram";
import { useNotification } from "../contexts/NotificationContext";
import { PROGRAM_ID } from "../lib/program";
import type { EventType } from "../types";

const PROGRAM_LOG_PREFIX = "Program data: ";

const EVENT_NAME_MAP: Record<string, EventType> = {
  stakeEvent: "stake",
  unstakeEvent: "unstake",
  claimEvent: "claim",
  emergencyWithdrawEvent: "emergencyWithdraw",
  rewardVaultFundedEvent: "fundRewardVault",
  rewardRateUpdatedEvent: "rewardRateUpdated",
  poolPausedEvent: "poolPaused",
  poolUnpausedEvent: "poolUnpaused",
  adminTransferProposedEvent: "adminTransferProposed",
  adminTransferredEvent: "adminTransferred",
  poolClosedEvent: "poolClosed",
  rewardWithdrawnEvent: "rewardWithdrawn",
  poolInitializedEvent: "poolInitialized",
  rewardAddedEvent: "rewardAdded",
  rewardRemovedEvent: "rewardRemoved",
};

/**
 * 订阅链上程序事件，实时推送到通知中心。
 * 钱包连接时订阅，断开或网络切换时自动取消。
 */
export function useOnChainNotifications() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const ctx = useProgram();
  const { addNotification } = useNotification();
  const subRef = useRef<number | null>(null);

  useEffect(() => {
    if (!publicKey || !ctx) return;

    const subId = connection.onLogs(
      PROGRAM_ID,
      (logInfo, context) => {
        if (!logInfo.logs) return;

        for (const log of logInfo.logs) {
          if (!log.startsWith(PROGRAM_LOG_PREFIX) || log === "Program data: ") continue;
          const base64 = log.slice(PROGRAM_LOG_PREFIX.length);
          try {
            const decoded = ctx.program.coder.events.decode(base64);
            if (!decoded) continue;

            const eventType = EVENT_NAME_MAP[decoded.name];
            if (!eventType) continue;

            addNotification({
              signature: logInfo.signature,
              slot: context.slot ?? 0,
              blockTime: Math.floor(Date.now() / 1000),
              eventType,
              eventData: decoded.data,
              fee: 0,
              success: !logInfo.err,
            });
          } catch {
            // skip unparseable logs
          }
        }
      },
      "confirmed",
    );

    subRef.current = subId;

    return () => {
      if (subRef.current !== null) {
        connection.removeOnLogsListener(subRef.current);
        subRef.current = null;
      }
    };
  }, [connection, publicKey, ctx, addNotification]);
}
