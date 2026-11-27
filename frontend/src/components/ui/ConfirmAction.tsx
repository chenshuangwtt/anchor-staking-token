import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppDialog } from "./Dialog";
import { Button } from "./Button";
import {
  createConfirmationController,
  type ConfirmationRequest,
} from "../../lib/confirmationController";

export interface ConfirmActionOptions {
  title: string;
  description: string;
  details?: { label: string; value: string }[];
  warning?: string;
  confirmLabel: string;
  destructive?: boolean;
}

type ConfirmAction = (options: ConfirmActionOptions, signal?: AbortSignal) => Promise<boolean>;
const ConfirmContext = createContext<ConfirmAction | null>(null);

export function ConfirmActionProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<ConfirmationRequest<ConfirmActionOptions> | null>(null);
  const controller = useRef(createConfirmationController<ConfirmActionOptions>(setRequest));
  const confirmAction = useCallback<ConfirmAction>(
    (options, signal) => controller.current.request(options, signal),
    [],
  );
  useEffect(() => () => controller.current.dispose(), []);

  return (
    <ConfirmContext.Provider value={confirmAction}>
      {children}
      <AppDialog
        open={request !== null}
        onOpenChange={(open) => {
          if (!open) controller.current.settle(false);
        }}
        title={request?.options.title ?? "确认操作"}
        description={request?.options.description}
        closeOnOverlay={false}
      >
        {request && (
          <>
            {request.options.details && (
              <dl className="space-y-3 text-sm">
                {request.options.details.map(({ label, value }) => (
                  <div key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="mt-0.5 break-all font-mono text-foreground">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {request.options.warning && (
              <p className="mt-4 text-sm text-destructive">{request.options.warning}</p>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => controller.current.settle(false)}>
                取消
              </Button>
              <Button
                variant={request.options.destructive ? "destructive" : "primary"}
                onClick={() => controller.current.settle(true)}
              >
                {request.options.confirmLabel}
              </Button>
            </div>
          </>
        )}
      </AppDialog>
    </ConfirmContext.Provider>
  );
}

/** 调用组件卸载或 scope 改变时，尚未确认的 Promise 安全返回 false。 */
export function useConfirmAction(scope?: string) {
  const confirm = useContext(ConfirmContext);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const current = new AbortController();
    controller.current = current;
    return () => {
      current.abort();
      controller.current = null;
    };
  }, [scope]);
  return useCallback(
    (options: ConfirmActionOptions) => {
      if (!confirm || !controller.current) return Promise.resolve(false);
      const signal = controller.current.signal;
      return confirm(options, signal).then((approved) => approved && !signal.aborted);
    },
    [confirm],
  );
}
