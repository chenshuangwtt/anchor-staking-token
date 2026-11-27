/**
 * useCreatePool Hook
 *
 * 创建新的质押池子的完整流程。
 *
 * 流程：
 * 1. 生成 poolState Keypair
 * 2. 创建或使用已有的 stakingMint
 * 3. 调用 initializePool（只创建池子 + 质押金库）
 * 4. 调用 addReward 添加奖励 token
 * 5. 可选：fundRewardVault 充值奖励金库
 */
import { useCallback, useRef, useState } from "react";
import {
  PublicKey,
  SystemProgram,
  Keypair,
  Transaction,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  MINT_SIZE,
  getMinimumBalanceForRentExemptMint,
  createInitializeMintInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { BN } from "@coral-xyz/anchor";
import { useProgram } from "./useProgram";
import { useRefreshAfterTransaction } from "./useRefreshAfterTransaction";
import { useWallet } from "@solana/wallet-adapter-react";
import { findVaultAuthority, findRewardConfig } from "../lib/pda";
import { translateError } from "../lib/errors";
import toast from "react-hot-toast";
import { parseRewardRate } from "../lib/rewardMath";
import { withPendingTransaction } from "../lib/transactionFeedback";
import { createTransactionGate } from "../lib/transactionGate";

async function createMintViaProvider(
  ctx: {
    connection: import("@solana/web3.js").Connection;
    provider: import("@coral-xyz/anchor").AnchorProvider;
  },
  mintAuthority: PublicKey,
  decimals = 6,
): Promise<PublicKey> {
  const mintKp = Keypair.generate();
  const lamports = await getMinimumBalanceForRentExemptMint(ctx.connection);

  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: ctx.provider.wallet.publicKey,
      newAccountPubkey: mintKp.publicKey,
      space: MINT_SIZE,
      lamports,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeMintInstruction(
      mintKp.publicKey,
      decimals,
      mintAuthority,
      null,
      TOKEN_PROGRAM_ID,
    ),
  );

  await withPendingTransaction(ctx.provider.sendAndConfirm(tx, [mintKp]), "请确认创建 Token Mint，并等待链上结果");
  return mintKp.publicKey;
}

export function useCreatePool() {
  const ctx = useProgram();
  const refreshAfterTransaction = useRefreshAfterTransaction();
  const wallet = useWallet();
  const [loading, setLoading] = useState(false);
  const gate = useRef(createTransactionGate());

  const createPool = useCallback(
    async (params: {
      stakingMintAddress?: string;
      rewardMintAddress?: string;
      rewardRate: string;
      minStakeDuration: number;
      decimals?: number;
    }) => {
      if (!ctx || !wallet.publicKey) {
        toast.error("请先连接钱包");
        return null;
      }
      const rewardRate = parseRewardRate(params.rewardRate);
      if (rewardRate === null) {
        toast.error("奖励率必须是 0 至 u64 最大值之间的整数");
        return null;
      }
      if (!gate.current.enter()) return null;
      setLoading(true);
      let initializedPool: PublicKey | null = null;
      try {
        const admin = wallet.publicKey;
        const poolState = Keypair.generate();
        const decimals = params.decimals ?? 6;

        // 解析或创建 stakingMint
        let stakingMint: PublicKey;
        if (params.stakingMintAddress) {
          stakingMint = new PublicKey(params.stakingMintAddress);
        } else {
          stakingMint = await createMintViaProvider(ctx, admin, decimals);
        }

        // 解析或创建 rewardMint
        let rewardMint: PublicKey;
        if (params.rewardMintAddress) {
          rewardMint = new PublicKey(params.rewardMintAddress);
        } else {
          rewardMint = await createMintViaProvider(ctx, admin, decimals);
        }

        // 推导 PDA
        const [vaultAuthority] = findVaultAuthority(poolState.publicKey);
        const stakingVault = getAssociatedTokenAddressSync(stakingMint, vaultAuthority, true);
        const rewardVault = getAssociatedTokenAddressSync(rewardMint, vaultAuthority, true);
        const [rewardConfig] = findRewardConfig(poolState.publicKey, rewardMint);

        // 1. initializePool（只创建池子 + 质押金库）
        await withPendingTransaction(ctx.program.methods
          .initializePool(new BN(params.minStakeDuration))
          .accounts({
            admin,
            poolState: poolState.publicKey,
            stakingMint,
            vaultAuthority,
            stakingVault,
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
            rent: SYSVAR_RENT_PUBKEY,
          })
          .signers([poolState])
          .rpc(), "请确认初始化池子，并等待链上结果");
        initializedPool = poolState.publicKey;

        // 2. addReward（添加奖励 token）
        await withPendingTransaction(ctx.program.methods
          .addReward(new BN(rewardRate))
          .accounts({
            admin,
            poolState: poolState.publicKey,
            rewardMint,
            vaultAuthority,
            rewardVault,
            rewardConfig,
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
            rent: SYSVAR_RENT_PUBKEY,
          })
          .rpc(), "请确认添加奖励配置，并等待链上结果");
        refreshAfterTransaction(poolState.publicKey, admin);

        toast.success(`质押池已创建: ${poolState.publicKey.toBase58().slice(0, 8)}...`);
        return poolState.publicKey;
      } catch (e) {
        // 初始化已确认但添加奖励失败时，仍需显示链上已创建的池子。
        if (initializedPool) refreshAfterTransaction(initializedPool, wallet.publicKey);
        toast.error(translateError(e));
        return null;
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [ctx, wallet, refreshAfterTransaction],
  );

  return { createPool, loading };
}
