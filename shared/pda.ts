/**
 * 共享 PDA 推导工具
 *
 * 测试和前端共同使用的 PDA 推导逻辑，seed 字符串必须与
 * programs/anchor-staking-token/src/lib.rs 中的 const 定义一致。
 */
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";

export const VAULT_AUTHORITY_SEED = "vault_authority";
export const USER_STAKE_SEED = "user_stake";
export const REWARD_CONFIG_SEED = "reward_config";
export const USER_REWARD_SEED = "user_reward";

export function findVaultAuthority(
  poolState: PublicKey,
  programId: PublicKey,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(VAULT_AUTHORITY_SEED), poolState.toBuffer()],
    programId,
  );
}

export function findUserStake(
  poolState: PublicKey,
  user: PublicKey,
  programId: PublicKey,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(USER_STAKE_SEED), poolState.toBuffer(), user.toBuffer()],
    programId,
  );
}

export function findRewardConfig(
  poolState: PublicKey,
  rewardMint: PublicKey,
  programId: PublicKey,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(REWARD_CONFIG_SEED), poolState.toBuffer(), rewardMint.toBuffer()],
    programId,
  );
}

export function findUserReward(
  user: PublicKey,
  rewardConfig: PublicKey,
  programId: PublicKey,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(USER_REWARD_SEED), user.toBuffer(), rewardConfig.toBuffer()],
    programId,
  );
}

export function findStakingVault(
  stakingMint: PublicKey,
  vaultAuthority: PublicKey,
): PublicKey {
  return getAssociatedTokenAddressSync(stakingMint, vaultAuthority, true);
}

export function findRewardVault(
  rewardMint: PublicKey,
  vaultAuthority: PublicKey,
): PublicKey {
  return getAssociatedTokenAddressSync(rewardMint, vaultAuthority, true);
}
