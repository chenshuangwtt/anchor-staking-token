import { useCallback } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { useSWRConfig } from "swr";
import type { PublicKey } from "@solana/web3.js";
import { isAffectedQuery } from "../lib/queryKeys";

/** .rpc()/sendAndConfirm 成功后调用，仅重查当前网络受影响的活跃查询。 */
export function useRefreshAfterTransaction() {
  const { connection } = useConnection();
  const { mutate } = useSWRConfig();

  return useCallback(
    (pool?: PublicKey, wallet?: PublicKey) => {
      void mutate((key: unknown) =>
        isAffectedQuery(key, connection.rpcEndpoint, pool?.toBase58(), wallet?.toBase58()),
      ).catch((error: unknown) => console.warn("交易已确认，但页面刷新失败", error));
    },
    [connection.rpcEndpoint, mutate],
  );
}
