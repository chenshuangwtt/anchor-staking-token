/**
 * useStakeActions Hook
 *
 * 封装用户侧的质押操作指令：stake、unstake、claimReward、emergencyWithdraw、fundRewardVault。
 * 支持多奖励 token 架构，stake/unstake 通过 remaining_accounts 传入所有 RewardConfig + UserRewardEntry 对。
 */
import { useCallback, useRef, useState } from "react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { BN } from "@coral-xyz/anchor";
import { useProgram } from "./useProgram";
import { useRefreshAfterTransaction } from "./useRefreshAfterTransaction";
import { useWallet } from "@solana/wallet-adapter-react";
import { findVaultAuthority, findUserStake, findUserReward } from "../lib/pda";
import { translateError } from "../lib/errors";
import { assertRewardConfigWritable } from "../lib/idlGuard";
import idlJson from "../lib/idl.json";
import type { RewardConfigInfo } from "../types";
import toast from "react-hot-toast";
import { useConfirmAction } from "../components/ui/ConfirmAction";
import { withPendingTransaction } from "../lib/transactionFeedback";
import { createTransactionGate } from "../lib/transactionGate";
import { submitClaimReward } from "../lib/claimRewardTransaction";

/**
 * @param poolPubkey - 池子状态账户地址
 * @param stakingMint - 质押 token 的 mint
 * @param stakingVault - 质押金库地址
 * @param rewards - 池子的所有 RewardConfig 列表
 * @param onSuccess - 操作成功后的回调
 */
export function useStakeActions(
  poolPubkey: PublicKey,
  stakingMint: PublicKey,
  stakingVault: PublicKey,
  rewards: RewardConfigInfo[],
  onSuccess?: () => void,
) {
  const ctx = useProgram();
  const refreshAfterTransaction = useRefreshAfterTransaction();
  const wallet = useWallet();
  const [loading, setLoading] = useState(false);
  const gate = useRef(createTransactionGate());
  const confirmAction = useConfirmAction(`${poolPubkey.toBase58()}:${wallet.publicKey?.toBase58() ?? ""}`);
  const otherConfigs = useCallback(
    (target: PublicKey) => rewards.filter((r) => !r.pubkey.equals(target)).map((r) => ({
      pubkey: r.pubkey, isWritable: true, isSigner: false,
    })),
    [rewards],
  );

  /** 构造 remaining_accounts：(RewardConfig, UserRewardEntry) 成对传入 */
  const buildRemainingAccounts = useCallback(
    async (userPubkey: PublicKey) => {
      const accounts: { pubkey: PublicKey; isWritable: boolean; isSigner: boolean }[] = [];
      for (const r of rewards) {
        const [userRewardEntry] = findUserReward(userPubkey, r.pubkey);
        accounts.push({ pubkey: r.pubkey, isWritable: true, isSigner: false });
        accounts.push({ pubkey: userRewardEntry, isWritable: true, isSigner: false });
      }
      return accounts;
    },
    [rewards],
  );

  /** 确保 UserRewardEntry 已初始化（首次使用前调用 init_user_reward） */
  const ensureUserRewardEntries = useCallback(
    async (userPubkey: PublicKey, signer: any) => {
      for (const r of rewards) {
        const [userRewardEntry] = findUserReward(userPubkey, r.pubkey);
        if (await ctx!.connection.getAccountInfo(userRewardEntry)) continue;
        try {
          await withPendingTransaction(ctx!.program.methods
            .initUserReward()
            .accounts({
              user: userPubkey,
              poolState: poolPubkey,
              rewardConfig: r.pubkey,
              userRewardEntry,
              systemProgram: SystemProgram.programId,
            })
            .signers(signer ? [signer] : [])
            .rpc());
        } catch (error) {
          // 并发初始化已完成时可继续；钱包拒绝或 RPC 错误必须向用户报告。
          if (!await ctx!.connection.getAccountInfo(userRewardEntry)) throw error;
        }
      }
    },
    [ctx, poolPubkey, rewards],
  );

  const stake = useCallback(
    async (amount: string, lockDuration = 0): Promise<boolean> => {
      if (!ctx || !wallet.publicKey) {
        toast.error("请先连接钱包");
        return false;
      }
      if (!gate.current.enter()) return false;
      setLoading(true);
      try {
        const [vaultAuthority] = findVaultAuthority(poolPubkey);
        const [userStake] = findUserStake(poolPubkey, wallet.publicKey);
        const userStakingAta = getAssociatedTokenAddressSync(stakingMint, wallet.publicKey);

        // 确保所有 UserRewardEntry 已初始化
        await ensureUserRewardEntries(wallet.publicKey, null);

        const remainingAccounts = await buildRemainingAccounts(wallet.publicKey);

        const methods = ctx.program.methods as any;
        const instruction =
          lockDuration === 0
            ? methods.stake(new BN(amount))
            : methods.stakeWithLock?.(new BN(amount), new BN(lockDuration));
        if (!instruction) throw new Error("锁仓指令尚未写入前端 IDL，请先构建并同步新 IDL");
        const tx = await withPendingTransaction<string>(instruction
          .accounts({
            user: wallet.publicKey,
            poolState: poolPubkey,
            stakingMint,
            vaultAuthority,
            userStakingTokenAccount: userStakingAta,
            stakingVault,
            userStake,
            tokenProgram: TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
          })
          .remainingAccounts(remainingAccounts)
          .rpc());

        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success(`质押成功: ${tx.slice(0, 8)}...`);
        onSuccess?.();
        return true;
      } catch (e) {
        toast.error(translateError(e));
        return false;
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [
      ctx,
      wallet,
      poolPubkey,
      stakingMint,
      stakingVault,
      ensureUserRewardEntries,
      buildRemainingAccounts,
      onSuccess,
      refreshAfterTransaction,
    ],
  );

  const unstake = useCallback(
    async (amount: string): Promise<boolean> => {
      if (!ctx || !wallet.publicKey) {
        toast.error("请先连接钱包");
        return false;
      }
      if (!gate.current.enter()) return false;
      setLoading(true);
      try {
        const [vaultAuthority] = findVaultAuthority(poolPubkey);
        const [userStake] = findUserStake(poolPubkey, wallet.publicKey);
        const userStakingAta = getAssociatedTokenAddressSync(stakingMint, wallet.publicKey);

        await ensureUserRewardEntries(wallet.publicKey, null);
        const remainingAccounts = await buildRemainingAccounts(wallet.publicKey);

        const tx = await withPendingTransaction(ctx.program.methods
          .unstake(new BN(amount))
          .accounts({
            user: wallet.publicKey,
            poolState: poolPubkey,
            stakingMint,
            vaultAuthority,
            userStake,
            stakingVault,
            userStakingTokenAccount: userStakingAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .remainingAccounts(remainingAccounts)
          .rpc());

        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success(`解除质押成功: ${tx.slice(0, 8)}...`);
        onSuccess?.();
        return true;
      } catch (e) {
        toast.error(translateError(e));
        return false;
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [
      ctx,
      wallet,
      poolPubkey,
      stakingMint,
      stakingVault,
      ensureUserRewardEntries,
      buildRemainingAccounts,
      onSuccess,
      refreshAfterTransaction,
    ],
  );

  /** 领取指定奖励 token 的待领取奖励 */
  const claimReward = useCallback(
    async (rewardConfig: RewardConfigInfo) => {
      if (!ctx || !wallet.publicKey) {
        toast.error("请先连接钱包");
        return;
      }
      if (!gate.current.enter()) return;
      setLoading(true);
      try {
        const tx = await withPendingTransaction(submitClaimReward({
          program: ctx.program,
          connection: ctx.connection,
          poolPubkey,
          user: wallet.publicKey,
          rewardConfig,
          remainingAccounts: otherConfigs(rewardConfig.pubkey),
        }));

        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success(`领取成功: ${tx.slice(0, 8)}...`);
        onSuccess?.();
      } catch (e) {
        toast.error(translateError(e));
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction, otherConfigs],
  );

  const emergencyWithdraw = useCallback(async () => {
    if (!ctx || !wallet.publicKey) {
      toast.error("请先连接钱包");
      return;
    }
    if (!gate.current.enter()) return;
    setLoading(true);
    try {
      if (!await confirmAction({
        title: "紧急取回全部本金",
        description: "此操作退回全部质押本金，但会放弃所有尚未领取的奖励。",
        details: [
          { label: "池子地址", value: poolPubkey.toBase58() },
          { label: "质押代币 Mint", value: stakingMint.toBase58() },
        ],
        warning: "未领取奖励会被放弃；请确认普通解除质押或领取奖励无法满足需求后再继续。",
        confirmLabel: "放弃奖励并取回本金",
        destructive: true,
      })) return;
      const [vaultAuthority] = findVaultAuthority(poolPubkey);
      const [userStake] = findUserStake(poolPubkey, wallet.publicKey);
      const userStakingAta = getAssociatedTokenAddressSync(stakingMint, wallet.publicKey);

      await ensureUserRewardEntries(wallet.publicKey, null);
      const remainingAccounts = await buildRemainingAccounts(wallet.publicKey);
      const tx = await withPendingTransaction(ctx.program.methods
        .emergencyWithdraw()
        .accounts({
          user: wallet.publicKey,
          poolState: poolPubkey,
          vaultAuthority,
          userStake,
          stakingVault,
          userStakingTokenAccount: userStakingAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts(remainingAccounts)
        .rpc());

      refreshAfterTransaction(poolPubkey, wallet.publicKey);
      toast.success(`紧急取回成功: ${tx.slice(0, 8)}...`);
      onSuccess?.();
    } catch (e) {
      toast.error(translateError(e));
    } finally {
      gate.current.leave();
      setLoading(false);
    }
  }, [
    ctx,
    wallet,
    poolPubkey,
    stakingMint,
    stakingVault,
    ensureUserRewardEntries,
    buildRemainingAccounts,
    confirmAction,
    onSuccess,
    refreshAfterTransaction,
  ]);

  /** 向指定奖励金库充值 */
  const fundRewardVault = useCallback(
    async (amount: string, rewardConfig: RewardConfigInfo): Promise<boolean> => {
      if (!ctx || !wallet.publicKey) {
        toast.error("请先连接钱包");
        return false;
      }
      if (!gate.current.enter()) return false;
      setLoading(true);
      try {
        assertRewardConfigWritable(idlJson, "fund_reward_vault");
        const funderAta = getAssociatedTokenAddressSync(rewardConfig.rewardMint, wallet.publicKey);

        const tx = await withPendingTransaction(ctx.program.methods
          .fundRewardVault(new BN(amount))
          .accounts({
            funder: wallet.publicKey,
            poolState: poolPubkey,
            rewardConfig: rewardConfig.pubkey,
            funderRewardTokenAccount: funderAta,
            rewardVault: rewardConfig.rewardVault,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .remainingAccounts(otherConfigs(rewardConfig.pubkey))
          .rpc());

        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success(`充值成功: ${tx.slice(0, 8)}...`);
        onSuccess?.();
        return true;
      } catch (e) {
        toast.error(translateError(e));
        return false;
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction, otherConfigs],
  );

  const closeRewardEntry = useCallback(async (rewardConfig: RewardConfigInfo) => {
    if (!ctx || !wallet.publicKey) return;
    if (!gate.current.enter()) return;
    setLoading(true);
    try {
      const methods = ctx.program.methods as any;
      if (!methods.closeUserRewardEntry) throw new Error("请先同步 P2-B 生成的 IDL");
      const [userStake] = findUserStake(poolPubkey, wallet.publicKey);
      const [userRewardEntry] = findUserReward(wallet.publicKey, rewardConfig.pubkey);
      await withPendingTransaction(methods.closeUserRewardEntry().accounts({
        user: wallet.publicKey, poolState: poolPubkey, userStake,
        rewardConfig: rewardConfig.pubkey, userRewardEntry,
      }).rpc());
      refreshAfterTransaction(poolPubkey, wallet.publicKey);
      toast.success("奖励条目已关闭");
      onSuccess?.();
    } catch (e) { toast.error(translateError(e)); }
    finally { gate.current.leave(); setLoading(false); }
  }, [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction]);

  const closeStakeAccount = useCallback(async () => {
    if (!ctx || !wallet.publicKey) return;
    if (!gate.current.enter()) return;
    setLoading(true);
    try {
      const methods = ctx.program.methods as any;
      if (!methods.closeUserStake) throw new Error("请先同步 P2-B 生成的 IDL");
      const [userStake] = findUserStake(poolPubkey, wallet.publicKey);
      await withPendingTransaction(methods.closeUserStake().accounts({ user: wallet.publicKey, poolState: poolPubkey, userStake }).rpc());
      refreshAfterTransaction(poolPubkey, wallet.publicKey);
      toast.success("空仓位账户已关闭");
      onSuccess?.();
    } catch (e) { toast.error(translateError(e)); }
    finally { gate.current.leave(); setLoading(false); }
  }, [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction]);

  return { stake, unstake, claimReward, emergencyWithdraw, fundRewardVault, closeRewardEntry, closeStakeAccount, loading };
}
