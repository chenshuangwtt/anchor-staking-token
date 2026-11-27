import { useMemo } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { Program, type Provider } from "@coral-xyz/anchor";
import idlJson from "../lib/idl.json";
import type { AnchorStakingToken } from "../lib/idl-types";

/** 公开数据不依赖钱包连接；只提供查询所需的 Connection。 */
export function useReadOnlyProgram() {
  const { connection } = useConnection();
  const program = useMemo(
    () =>
      new Program<AnchorStakingToken>(idlJson as AnchorStakingToken, { connection } as Provider),
    [connection],
  );
  return { program, connection };
}
