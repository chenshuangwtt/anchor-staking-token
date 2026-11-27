export interface ConfirmationRequest<T> {
  options: T;
  resolve: (confirmed: boolean) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

/** 一次只保留一个待确认请求；取消、调用方卸载和 Provider 卸载均结算为 false。 */
export function createConfirmationController<T>(
  onChange: (request: ConfirmationRequest<T> | null) => void,
) {
  let active: ConfirmationRequest<T> | null = null;
  const finish = (confirmed: boolean, update = true) => {
    const current = active;
    if (!current) return;
    active = null;
    if (current.signal && current.onAbort)
      current.signal.removeEventListener("abort", current.onAbort);
    if (update) onChange(null);
    current.resolve(confirmed && !current.signal?.aborted);
  };
  return {
    request(options: T, signal?: AbortSignal): Promise<boolean> {
      if (active || signal?.aborted) return Promise.resolve(false);
      return new Promise<boolean>((resolve) => {
        const next: ConfirmationRequest<T> = { options, resolve, signal };
        next.onAbort = () => finish(false);
        active = next;
        signal?.addEventListener("abort", next.onAbort, { once: true });
        onChange(next);
      });
    },
    settle: (confirmed: boolean) => finish(confirmed),
    dispose: () => finish(false, false),
  };
}
