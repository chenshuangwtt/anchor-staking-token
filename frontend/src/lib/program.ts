/**
 * 程序常量定义
 *
 * Program ID 直接从 IDL JSON 读取，copy-idl 后自动同步，无需手动修改。
 * PDA seed 字符串必须与 programs/anchor-staking-token/src/lib.rs 中的 const 定义一致。
 */
import { PublicKey } from "@solana/web3.js";
import idlJson from "./idl.json";

export const PROGRAM_ID = new PublicKey(idlJson.address);

export const VAULT_AUTHORITY_SEED = "vault_authority";
export const USER_STAKE_SEED = "user_stake";
export const REWARD_CONFIG_SEED = "reward_config";
export const USER_REWARD_SEED = "user_reward";
