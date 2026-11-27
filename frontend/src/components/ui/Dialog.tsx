import type { ReactNode } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";

export interface AppDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  busy?: boolean;
  closeOnOverlay?: boolean;
}

/** 仅负责弹层语义和焦点；交易提交仍由调用方显式触发。 */
export function AppDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  busy = false,
  closeOnOverlay = true,
}: AppDialogProps) {
  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy || next) onOpenChange(next);
      }}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-[100] bg-black/40" />
        <RadixDialog.Content
          className="fixed left-1/2 top-1/2 z-[101] max-h-[min(85vh,48rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-surface border border-border bg-surface p-6 text-foreground shadow-popover focus:outline-none"
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (busy || !closeOnOverlay) event.preventDefault();
          }}
        >
          <RadixDialog.Title className="text-lg font-semibold">{title}</RadixDialog.Title>
          {description ? (
            <RadixDialog.Description className="mt-2 text-sm text-muted-foreground">
              {description}
            </RadixDialog.Description>
          ) : (
            <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
          )}
          <div className="mt-5">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
