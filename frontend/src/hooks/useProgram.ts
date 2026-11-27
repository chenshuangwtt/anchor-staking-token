/**
 * useProgram Hook
 *
 * 创建并缓存 Anchor Program 实例。
 *
 * Anchor Program 是与链上程序交互的核心对象，它封装了：
 * - IDL（接口描述语言），定义了所有指令的参数和账户结构
 * - Provider（包含 connection + wallet），用于签名和发送交易
 *
 * 使用 useMemo 确保只在 wallet 或 connection 变化时重新创建实例。
 * 当钱包未连接时返回 null，调用方需要处理这个情况。
 */
import { useMemo } from "react";
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react";
import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { PROGRAM_ID } from "../lib/program";
import idlJson from "../lib/idl.json";
import type { AnchorStakingToken } from "../lib/idl-types";

export function useProgram() {
  // useConnection() 提供当前的 Solana RPC 连接
  const { connection } = useConnection();

  // useAnchorProvider() 返回已连接的钱包适配器（Phantom / Solflare 等）
  // 如果用户未连接钱包，wallet 为 undefined
  const wallet = useAnchorWallet();

  return useMemo(() => {
    // 钱包未连接时无法创建 Program 实例
    if (!wallet) return null;

    // AnchorProvider 封装了 connection + wallet，是发送交易的基础设施
    // commitment: "confirmed" 表示等待区块确认（安全性 vs 速度的平衡）
    const provider = new AnchorProvider(connection, wallet, {
      commitment: "confirmed",
    });

    // 创建 Program 实例，传入 IDL 和 provider
    // IDL 描述了链上程序的所有指令和账户结构，Anchor 据此自动生成
    // 类型安全的 RPC 调用方法（如 program.methods.stake()）
    const program = new Program(idlJson as AnchorStakingToken, provider);

    return { program, provider, connection };
  }, [connection, wallet]);
}
