/**
 * PDA 地址推导工具（前端封装）
 *
 * 复用 shared/pda.ts 的推导逻辑，绑定 PROGRAM_ID 为默认参数。
 */
import { PublicKey } from "@solana/web3.js";
import { PROGRAM_ID } from "./program";
import {
  findVaultAuthority as _findVaultAuthority,
  findUserStake as _findUserStake,
  findRewardConfig as _findRewardConfig,
  findUserReward as _findUserReward,
  findStakingVault,
  findRewardVault,
} from "../../../shared/pda";

export { findStakingVault, findRewardVault };

export function findVaultAuthority(poolState: PublicKey): [PublicKey, number] {
  return _findVaultAuthority(poolState, PROGRAM_ID);
}

export function findUserStake(poolState: PublicKey, user: PublicKey): [PublicKey, number] {
  return _findUserStake(poolState, user, PROGRAM_ID);
}

export function findRewardConfig(poolState: PublicKey, rewardMint: PublicKey): [PublicKey, number] {
  return _findRewardConfig(poolState, rewardMint, PROGRAM_ID);
}

export function findUserReward(user: PublicKey, rewardConfig: PublicKey): [PublicKey, number] {
  return _findUserReward(user, rewardConfig, PROGRAM_ID);
}
