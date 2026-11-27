import type { HTMLAttributes } from "react";
import { POOL_STATUS_LABEL, type PoolStatus } from "../../lib/poolStatus";

type Variant = "neutral" | "success" | "warning" | "destructive";

const variants: Record<Variant, string> = {
  neutral: "bg-secondary text-foreground",
  success: "bg-green-100 text-success",
  warning: "bg-yellow-100 text-warning",
  destructive: "bg-red-100 text-destructive",
};

export function Badge({ variant = "neutral", className = "", ...props }: HTMLAttributes<HTMLSpanElement> & { variant?: Variant }) {
  return <span {...props} className={`inline-flex items-center rounded-control px-2 py-0.5 text-xs font-medium ${variants[variant]} ${className}`} />;
}

const statusVariants: Record<PoolStatus, Variant> = {
  Active: "success",
  Paused: "warning",
  "Rewards Exhausted": "neutral",
  Closing: "destructive",
};

export function StatusBadge({ status, projected = false, ...props }: Omit<HTMLAttributes<HTMLSpanElement>, "children"> & { status: PoolStatus; projected?: boolean }) {
  return <Badge {...props} variant={statusVariants[status]}>{POOL_STATUS_LABEL[status]}{projected ? "（待链上结算）" : ""}</Badge>;
}
