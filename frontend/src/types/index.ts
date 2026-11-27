/**
 * 前端类型定义
 *
 * 定义前端使用的数据接口，将链上账户的原始字段映射为 camelCase 命名。
 * Anchor 生成的 TypeScript 类型使用 camelCase（如 pool_state → poolState），
 * 但通过 program.account.fetch() 获取的数据已经是 camelCase，这里做一层
 * 明确的类型约束，方便在组件中使用。
 */
import { PublicKey } from "@solana/web3.js";
import BN from "bn.js";

/**
 * 奖励配置信息 — 对应链上 RewardConfig 账户
 *
 * 每个池子可以有多个 RewardConfig，每个对应一种奖励 token。
 * PDA seeds: ["reward_config", pool.key(), reward_mint.key()]
 */
export interface RewardConfigInfo {
  pubkey: PublicKey; // RewardConfig PDA 地址
  pool: PublicKey; // 所属池子地址
  rewardMint: PublicKey; // 奖励 token mint
  rewardVault: PublicKey; // 奖励金库 ATA
  rewardRatePerSecond: BN; // 每秒奖励速率
  accRewardPerShare: BN; // 累计每股奖励（u128，放大 1e12）
  lastRewardTime: BN; // 上次结算时间戳
  decimals: number; // 奖励 token 小数位数
  vaultBalance: number; // 奖励金库余额
  freeBudget: BN; // 可用于未来释放的预算（原始单位）
  reservedUnclaimed: BN; // 已承诺尚未领取（原始单位）
}

/**
 * 用户奖励条目 — 对应链上 UserRewardEntry 账户
 *
 * 每个用户在每个 RewardConfig 上有唯一的一个 UserRewardEntry。
 * PDA seeds: ["user_reward", user.key(), reward_config.key()]
 */
export interface UserRewardEntryInfo {
  pubkey: PublicKey; // UserRewardEntry PDA 地址
  exists?: boolean; // 是否存在真实链上账户；不将合成的零值条目用于清算
  user: PublicKey; // 用户钱包地址
  rewardConfig: PublicKey; // 对应的 RewardConfig 地址
  rewardDebt: BN; // 奖励债务（u128）
  pendingReward: BN; // 待领取奖励
}

/**
 * 池子信息 — 对应链上 PoolState 账户
 *
 * 每个池子定义了一个 stakingMint 和多个 RewardConfig（多种奖励 token）。
 */
export interface PoolInfo {
  pubkey: PublicKey; // 池子状态账户地址（链上 PDA）
  createdSlot?: number; // 经 PoolInitializedEvent 验证的链上创建 Slot；未知时不显示
  admin: PublicKey; // 管理员钱包地址
  stakingMint: PublicKey; // 质押 token 的 mint 地址
  stakingVault: PublicKey; // 质押金库 ATA 地址
  vaultAuthorityBump: number; // vault authority PDA 的 bump 种子
  totalStaked: BN; // 池子总质押量
  paused: boolean; // 是否暂停
  rewardsExhausted: boolean; // 是否已由交易确认预算耗尽
  closing: boolean; // 已永久停止运营，用户仍可领取和退出
  openUserStakes: number; // 尚未销户的用户仓位 PDA 数量
  openRewardEntries: number; // 尚未销户的奖励条目 PDA 数量
  exhaustedAt: BN; // 实际耗尽时间（链上秒）
  minStakeDuration: BN; // 最小锁仓时间（秒）
  pendingAdmin: PublicKey; // 待确认的新管理员
  rewardCount: number; // 当前奖励 token 数量
  maxBoostBps: number; // 最大 boost 基点（10000=1x，20000=2x）
  boostMaxPeriod: BN; // 达到最大 boost 所需秒数
  totalBoostedShares: BN; // 所有用户的 boosted_amount 之和
  stakingDecimals: number; // staking token 的小数位数
  rewards: RewardConfigInfo[]; // 所有奖励配置列表
}

/**
 * 用户质押信息 — 对应链上 UserStake 账户
 *
 * 只记录质押金额，奖励信息拆分到 UserRewardEntry。
 */
export interface UserInfo {
  stakeAccountExists?: boolean; // 仅奖励条目存在时允许回收条目，不显示销毁不存在的仓位
  lockDuration: BN;
  unlockTime: BN;
  boostBps: number;
  boostedShares: BN;
  user: PublicKey; // 用户钱包地址
  amount: BN; // 当前质押金额
  lastStakeTime: BN; // 上次操作时间戳
  initialStakeTime: BN; // 连续质押起始时间（用于计算 boost）
  bump: number; // PDA 的 bump 种子
  entries: UserRewardEntryInfo[]; // 用户在各奖励上的条目
}

/**
 * 池子详情聚合数据 — 由 usePoolDetail hook 组装
 */
export interface PoolDetailData {
  pool: PoolInfo; // 池子基本信息
  userStake: UserInfo | null; // 当前用户的质押信息
  stakingVaultBalance: number; // 质押金库余额
  userStakingTokenBalance: number; // 用户钱包中的质押 token 余额
  stakingDecimals: number; // staking token 的小数位数
}

/**
 * 合约事件类型
 */
export type EventType =
  | "stake"
  | "unstake"
  | "claim"
  | "emergencyWithdraw"
  | "fundRewardVault"
  | "rewardRateUpdated"
  | "poolPaused"
  | "poolUnpaused"
  | "adminTransferProposed"
  | "adminTransferred"
  | "poolClosed"
  | "poolClosing"
  | "userRewardEntryClosed"
  | "userStakeClosed"
  | "rewardWithdrawn"
  | "poolInitialized"
  | "rewardAdded"
  | "rewardRemoved";

/**
 * 交易历史记录
 */
export interface TransactionRecord {
  signature: string;
  slot: number;
  blockTime: number | null;
  blockTimeSource?: "signature" | "transaction" | "block";
  transactionIndex?: number;
  eventIndex?: number;
  eventType: EventType;
  eventData: Record<string, any>;
  fee: number;
  success: boolean;
}
