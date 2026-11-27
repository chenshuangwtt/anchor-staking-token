import type { PublicKey } from "@solana/web3.js";

export function isPoolsRoute(pathname: string): boolean {
  return pathname === "/" || pathname.startsWith("/pool/");
}

export function poolDetailPath(pool: PublicKey): string {
  return `/pool/${pool.toBase58()}`;
}

export function notifyCreatedPool(
  pool: PublicKey | null,
  onCreated: (pool: PublicKey) => void,
): void {
  if (pool) onCreated(pool);
}

export function isAdminRoute(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}
