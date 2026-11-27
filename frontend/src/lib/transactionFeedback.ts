import toast from "react-hot-toast";

type PendingToast = { loading: (message: string) => string; dismiss: (id: string) => void };

// Success/Error 保留现有 Hook 的 toast.success/toast.error；普通说明与可预期阻断使用语义色。
export const showInfo = (message: string) =>
  toast(message, { icon: "i", style: { border: "1px solid var(--color-border)" } });
export const showWarning = (message: string) =>
  toast(message, { icon: "!", style: { border: "1px solid var(--color-warning)" } });

/** Anchor 的 .rpc() 仅在确认后返回；其内部无法可靠区分钱包签名与链上确认阶段。 */
export async function withPendingTransaction<T>(
  transaction: Promise<T>,
  message = "请在钱包中确认交易，并等待链上结果",
  feedback: PendingToast = toast,
): Promise<T> {
  const id = feedback.loading(message);
  try {
    return await transaction;
  } finally {
    feedback.dismiss(id);
  }
}
