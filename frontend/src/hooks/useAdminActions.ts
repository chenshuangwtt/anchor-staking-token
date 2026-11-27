/**
 * useAdminActions Hook
 *
 * 封装管理员操作指令，支持多奖励 token 架构。
 */
import { useCallback, useRef, useState } from "react";
import { PublicKey, SystemProgram, SYSVAR_RENT_PUBKEY } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountInstruction,
  getAccount,
} from "@solana/spl-token";
import { BN } from "@coral-xyz/anchor";
import { useProgram } from "./useProgram";
import { useRefreshAfterTransaction } from "./useRefreshAfterTransaction";
import { useWallet } from "@solana/wallet-adapter-react";
import { findVaultAuthority, findRewardConfig } from "../lib/pda";
import { translateError } from "../lib/errors";
import { assertRewardConfigWritable, assertSurplusCloseAccount } from "../lib/idlGuard";
import idlJson from "../lib/idl.json";
import type { RewardConfigInfo } from "../types";
import { accountField } from "../lib/poolQueries";
import toast from "react-hot-toast";
import { useConfirmAction } from "../components/ui/ConfirmAction";
import { formatRawTokenAmount } from "../lib/rewardMath";
import { showWarning, withPendingTransaction } from "../lib/transactionFeedback";
import { createTransactionGate } from "../lib/transactionGate";

export function useAdminActions(
  poolPubkey: PublicKey,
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
  const configMetas = useCallback(
    (exclude?: PublicKey) => rewards.filter((r) => !exclude?.equals(r.pubkey)).map((r) => ({
      pubkey: r.pubkey, isWritable: true, isSigner: false,
    })),
    [rewards],
  );

  /** 添加新的奖励 token */
  const addReward = useCallback(
    async (rewardMint: PublicKey, ratePerSecond: string): Promise<boolean> => {
      if (!ctx || !wallet.publicKey) return false;
      if (!gate.current.enter()) return false;
      setLoading(true);
      try {
        const [vaultAuthority] = findVaultAuthority(poolPubkey);
        const [rewardConfig] = findRewardConfig(poolPubkey, rewardMint);
        const rewardVault = getAssociatedTokenAddressSync(rewardMint, vaultAuthority, true);

        await withPendingTransaction(ctx.program.methods
          .addReward(new BN(ratePerSecond))
          .accounts({
            admin: wallet.publicKey,
            poolState: poolPubkey,
            rewardMint,
            vaultAuthority,
            rewardVault,
            rewardConfig,
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
            systemProgram: SystemProgram.programId,
            rent: SYSVAR_RENT_PUBKEY,
          })
          .remainingAccounts(configMetas())
          .rpc());
        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success("奖励已添加");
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
    [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction, configMetas],
  );

  /** 清算奖励配置；Closing 且权益归零时一并回收外部转入款。 */
  const removeReward = useCallback(
    async (rewardMint: PublicKey) => {
      if (!ctx || !wallet.publicKey) return;
      if (!gate.current.enter()) return;
      setLoading(true);
      try {
        assertSurplusCloseAccount(idlJson, "remove_reward", "admin_reward_token_account");
        const [vaultAuthority] = findVaultAuthority(poolPubkey);
        const [rewardConfig] = findRewardConfig(poolPubkey, rewardMint);
        const rewardVault = getAssociatedTokenAddressSync(rewardMint, vaultAuthority, true);
        const adminRewardAta = getAssociatedTokenAddressSync(rewardMint, wallet.publicKey);
        const vault = await getAccount(ctx.connection, rewardVault);
        const info = rewards.find((r) => r.rewardMint.equals(rewardMint));
        if (!info) throw new Error("奖励配置不存在，请刷新池子数据");
        if (!await confirmAction({
          title: "移除奖励配置",
          description: "将按链上前置条件移除配置并关闭奖励金库；关闭清算时可能一并回收外部转入余额。",
          details: [
            { label: "池子地址", value: poolPubkey.toBase58() },
            { label: "奖励代币 Mint", value: rewardMint.toBase58() },
            { label: "当前金库余额", value: `${formatRawTokenAmount(vault.amount, info.decimals)} Token（${vault.amount} 最小单位）` },
            { label: "管理员收款 ATA", value: adminRewardAta.toBase58() },
          ],
          warning: "交易时余额可能变化；外部转账人的所有权无法从金库证明。合约会重新校验用户权益。",
          confirmLabel: "移除奖励",
          destructive: true,
        })) return;
        const preIxs = [];
        if (!await ctx.connection.getAccountInfo(adminRewardAta)) {
          preIxs.push(createAssociatedTokenAccountInstruction(
            wallet.publicKey, adminRewardAta, wallet.publicKey, rewardMint,
          ));
        }

        await withPendingTransaction((ctx.program.methods as any)
          .removeReward()
          .accounts({
            admin: wallet.publicKey,
            poolState: poolPubkey,
            rewardMint,
            vaultAuthority,
            rewardVault,
            rewardConfig,
            adminRewardTokenAccount: adminRewardAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .remainingAccounts(configMetas(rewardConfig))
          .preInstructions(preIxs)
          .rpc());
        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success("奖励已移除");
        onSuccess?.();
      } catch (e) {
        toast.error(translateError(e));
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [ctx, wallet, poolPubkey, rewards, confirmAction, onSuccess, refreshAfterTransaction, configMetas],
  );

  /** 更新指定奖励的费率 */
  const updateRate = useCallback(
    async (newRate: string, rewardConfig: PublicKey) => {
      if (!ctx || !wallet.publicKey) return;
      if (!gate.current.enter()) return;
      setLoading(true);
      try {
        await withPendingTransaction(ctx.program.methods
          .updateRewardRate(new BN(newRate))
          .accounts({ admin: wallet.publicKey, poolState: poolPubkey, rewardConfig })
          .remainingAccounts(configMetas(rewardConfig))
          .rpc());
        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success("奖励速率已更新");
        onSuccess?.();
      } catch (e) {
        toast.error(translateError(e));
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction, configMetas],
  );

  const pause = useCallback(async () => {
    if (!ctx || !wallet.publicKey) return;
    if (!gate.current.enter()) return;
    setLoading(true);
    try {
      await withPendingTransaction(ctx.program.methods
        .pause()
        .accounts({ admin: wallet.publicKey, poolState: poolPubkey })
        .remainingAccounts(configMetas())
        .rpc());
      refreshAfterTransaction(poolPubkey, wallet.publicKey);
      toast.success("质押池已暂停");
      onSuccess?.();
    } catch (e) {
      toast.error(translateError(e));
    } finally {
      gate.current.leave();
      setLoading(false);
    }
  }, [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction, configMetas]);

  const unpause = useCallback(async () => {
    if (!ctx || !wallet.publicKey) return;
    if (!gate.current.enter()) return;
    setLoading(true);
    try {
      await withPendingTransaction(ctx.program.methods
        .unpause()
        .accounts({ admin: wallet.publicKey, poolState: poolPubkey })
        .remainingAccounts(configMetas())
        .rpc());
      refreshAfterTransaction(poolPubkey, wallet.publicKey);
      toast.success("质押池已恢复");
      onSuccess?.();
    } catch (e) {
      toast.error(translateError(e));
    } finally {
      gate.current.leave();
      setLoading(false);
    }
  }, [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction, configMetas]);

  const transferAdmin = useCallback(
    async (newAdminStr: string) => {
      if (!ctx || !wallet.publicKey) return;
      if (!gate.current.enter()) return;
      setLoading(true);
      try {
        const newAdmin = new PublicKey(newAdminStr);
        if (!await confirmAction({
          title: "转移管理员权限",
          description: "新管理员还需使用目标钱包接受提名；确认前不会发送交易。",
          details: [
            { label: "池子地址", value: poolPubkey.toBase58() },
            { label: "当前管理员", value: wallet.publicKey.toBase58() },
            { label: "新管理员", value: newAdmin.toBase58() },
          ],
          warning: "请仔细核对完整地址。接受后当前钱包将失去管理员权限。",
          confirmLabel: "提议转移",
          destructive: true,
        })) return;
        await withPendingTransaction(ctx.program.methods
          .transferAdmin(newAdmin)
          .accounts({ admin: wallet.publicKey, poolState: poolPubkey })
          .rpc());
        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success("管理员转移已提议");
        onSuccess?.();
      } catch (e) {
        toast.error(translateError(e));
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [ctx, wallet, poolPubkey, confirmAction, onSuccess, refreshAfterTransaction],
  );

  const acceptAdmin = useCallback(async () => {
    if (!ctx || !wallet.publicKey) return;
    if (!gate.current.enter()) return;
    setLoading(true);
    try {
      await withPendingTransaction(ctx.program.methods
        .acceptAdmin()
        .accounts({ newAdmin: wallet.publicKey, poolState: poolPubkey })
        .rpc());
      refreshAfterTransaction(poolPubkey, wallet.publicKey);
      toast.success("管理员转移完成");
      onSuccess?.();
    } catch (e) {
      toast.error(translateError(e));
    } finally {
      gate.current.leave();
      setLoading(false);
    }
  }, [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction]);

  /** 从指定奖励金库提取 */
  const withdrawReward = useCallback(
    async (rewardConfigInfo: RewardConfigInfo, amount?: number) => {
      if (!ctx || !wallet.publicKey) return;
      if (!gate.current.enter()) return;
      setLoading(true);
      try {
        assertRewardConfigWritable(idlJson, "withdraw_reward");
        const [vaultAuthority] = findVaultAuthority(poolPubkey);
        const adminRewardAta = getAssociatedTokenAddressSync(
          rewardConfigInfo.rewardMint,
          wallet.publicKey,
        );

        let withdrawAmount: string;
        if (amount === undefined || amount <= 0) {
          const config = await (ctx.program.account as any).rewardConfig.fetch(
            rewardConfigInfo.pubkey,
          );
          withdrawAmount = accountField(config, "freeBudget", "free_budget").toString();
          if (BigInt(withdrawAmount) <= 0n) {
            showWarning("没有可提取的未承诺奖励预算");
            return;
          }
        } else {
          if (!Number.isSafeInteger(amount)) throw new Error("提取数量必须是安全整数");
          withdrawAmount = amount.toString();
        }

        if (!await confirmAction({
          title: "提取未承诺奖励",
          description: "仅提取当前可退预算；链上会按交易时的账本重新校验。",
          details: [
            { label: "池子地址", value: poolPubkey.toBase58() },
            { label: "奖励代币 Mint", value: rewardConfigInfo.rewardMint.toBase58() },
            { label: "本次提取", value: `${formatRawTokenAmount(BigInt(withdrawAmount), rewardConfigInfo.decimals)} Token（${withdrawAmount} 最小单位）` },
            { label: "管理员收款 ATA", value: adminRewardAta.toBase58() },
          ],
          confirmLabel: "提取奖励",
          destructive: true,
        })) return;

        const preIxs = [];
        const ataInfo = await ctx.connection.getAccountInfo(adminRewardAta);
        if (!ataInfo) {
          preIxs.push(
            createAssociatedTokenAccountInstruction(
              wallet.publicKey,
              adminRewardAta,
              wallet.publicKey,
              rewardConfigInfo.rewardMint,
            ),
          );
        }

        await withPendingTransaction(ctx.program.methods
          .withdrawReward(new BN(withdrawAmount))
          .accounts({
            admin: wallet.publicKey,
            poolState: poolPubkey,
            rewardConfig: rewardConfigInfo.pubkey,
            vaultAuthority,
            rewardVault: rewardConfigInfo.rewardVault,
            adminRewardTokenAccount: adminRewardAta,
            tokenProgram: TOKEN_PROGRAM_ID,
          })
          .remainingAccounts(configMetas(rewardConfigInfo.pubkey))
          .preInstructions(preIxs)
          .rpc());
        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success(`已提取 ${withdrawAmount} 可用奖励预算`);
        onSuccess?.();
      } catch (e) {
        toast.error(translateError(e));
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [ctx, wallet, poolPubkey, confirmAction, onSuccess, refreshAfterTransaction, configMetas],
  );

  const closePool = useCallback(async () => {
    if (!ctx || !wallet.publicKey) return;
    if (!gate.current.enter()) return;
    setLoading(true);
    try {
      assertSurplusCloseAccount(idlJson, "close_pool", "admin_staking_token_account");
      const [vaultAuthority] = findVaultAuthority(poolPubkey);
      const stakingMint = (await (ctx.program.account as any).poolState.fetch(poolPubkey)).stakingMint as PublicKey;
      const adminStakingAta = getAssociatedTokenAddressSync(stakingMint, wallet.publicKey);
      const vault = await getAccount(ctx.connection, stakingVault);
      if (!await confirmAction({
        title: "最终销户",
        description: "仅在全部本金、奖励债务、用户账户和奖励配置清算后，才能永久关闭池子。",
        details: [
          { label: "池子地址", value: poolPubkey.toBase58() },
          { label: "质押代币 Mint", value: stakingMint.toBase58() },
          { label: "当前质押金库余额（最小单位）", value: vault.amount.toString() },
          { label: "管理员收款 ATA", value: adminStakingAta.toBase58() },
        ],
        warning: "不可撤销。交易时余额可能变化；外部转账人的所有权无法从金库证明。合约会重新校验所有清算条件。",
        confirmLabel: "永久销户",
        destructive: true,
      })) return;
      const preIxs = [];
      if (!await ctx.connection.getAccountInfo(adminStakingAta)) {
        preIxs.push(createAssociatedTokenAccountInstruction(
          wallet.publicKey, adminStakingAta, wallet.publicKey, stakingMint,
        ));
      }
      await withPendingTransaction((ctx.program.methods as any)
        .closePool()
        .accounts({
          admin: wallet.publicKey,
          poolState: poolPubkey,
          vaultAuthority,
          stakingVault,
          adminStakingTokenAccount: adminStakingAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .preInstructions(preIxs)
        .rpc());
      refreshAfterTransaction(poolPubkey, wallet.publicKey);
      toast.success("质押池已最终销户");
      onSuccess?.();
    } catch (e) {
      toast.error(translateError(e));
    } finally {
      gate.current.leave();
      setLoading(false);
    }
  }, [ctx, wallet, poolPubkey, stakingVault, confirmAction, onSuccess, refreshAfterTransaction]);

  /** 结算至当前链上时间并永久停发。实际指令需同步 P2-B 生成的 IDL。 */
  const beginClose = useCallback(async () => {
    if (!ctx || !wallet.publicKey) return;
    if (!gate.current.enter()) return;
    setLoading(true);
    try {
      const methods = ctx.program.methods as any;
      if (!methods.beginClose) throw new Error("请先同步 P2-B 生成的 IDL");
      if (!await confirmAction({
        title: "进入永久清算",
        description: "立即结算至当前链上时间并永久停止新增奖励；用户仍可领取历史奖励、退出本金。此步骤不是最终销户。",
        details: [{ label: "池子地址", value: poolPubkey.toBase58() }],
        warning: "进入关闭中状态后不可恢复，请先安排用户清算。",
        confirmLabel: "开始关闭清算",
        destructive: true,
      })) return;
      await withPendingTransaction(methods.beginClose()
        .accounts({ admin: wallet.publicKey, poolState: poolPubkey })
        .remainingAccounts(configMetas())
        .rpc());
      refreshAfterTransaction(poolPubkey, wallet.publicKey);
      toast.success("池子已进入永久清算状态");
      onSuccess?.();
    } catch (e) {
      toast.error(translateError(e));
    } finally {
      gate.current.leave();
      setLoading(false);
    }
  }, [ctx, wallet, poolPubkey, confirmAction, configMetas, onSuccess, refreshAfterTransaction]);

  /** 更新 boost 配置 */
  const updateBoostConfig = useCallback(
    async (maxBoostBps: number, boostMaxPeriod: number) => {
      if (!ctx || !wallet.publicKey) return;
      if (!gate.current.enter()) return;
      setLoading(true);
      try {
        await withPendingTransaction(ctx.program.methods
          .updateBoostConfig(maxBoostBps, new BN(boostMaxPeriod))
          .accounts({ admin: wallet.publicKey, poolState: poolPubkey })
          .rpc());
        refreshAfterTransaction(poolPubkey, wallet.publicKey);
        toast.success("Boost 配置已更新");
        onSuccess?.();
      } catch (e) {
        toast.error(translateError(e));
      } finally {
        gate.current.leave();
        setLoading(false);
      }
    },
    [ctx, wallet, poolPubkey, onSuccess, refreshAfterTransaction],
  );

  return {
    addReward,
    removeReward,
    updateRate,
    updateBoostConfig,
    pause,
    unpause,
    transferAdmin,
    acceptAdmin,
    withdrawReward,
    closePool,
    beginClose,
    loading,
  };
}
