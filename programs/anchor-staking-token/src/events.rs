use anchor_lang::prelude::*;

/// 池子初始化事件
#[event]
pub struct PoolInitializedEvent {
    pub pool_state: Pubkey,
    pub admin: Pubkey,
    pub staking_mint: Pubkey,
    pub staking_vault: Pubkey,
    pub min_stake_duration: i64,
}

/// 奖励配置添加事件
#[event]
pub struct RewardAddedEvent {
    pub pool_state: Pubkey,
    pub reward_config: Pubkey,
    pub reward_mint: Pubkey,
    pub reward_vault: Pubkey,
    pub reward_rate_per_second: u64,
}

/// 奖励配置移除事件
#[event]
pub struct RewardRemovedEvent {
    pub pool_state: Pubkey,
    pub reward_config: Pubkey,
    pub reward_mint: Pubkey,
}

/// 质押事件
#[event]
pub struct StakeEvent {
    pub pool_state: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub user_total_staked: u64,
    pub pool_total_staked: u64,
    pub timestamp: i64,
}

/// 领取奖励事件
#[event]
pub struct ClaimEvent {
    pub pool_state: Pubkey,
    pub user: Pubkey,
    pub reward_mint: Pubkey,
    pub amount: u64,
    pub timestamp: i64,
}

/// 赎回事件
#[event]
pub struct UnstakeEvent {
    pub pool_state: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub user_remaining_staked: u64,
    pub pool_total_staked: u64,
    pub timestamp: i64,
}

/// 奖励金库充值事件
#[event]
pub struct RewardVaultFundedEvent {
    pub pool_state: Pubkey,
    pub reward_config: Pubkey,
    pub funder: Pubkey,
    pub amount: u64,
}

/// 奖励费率更新事件
#[event]
pub struct RewardRateUpdatedEvent {
    pub pool_state: Pubkey,
    pub reward_config: Pubkey,
    pub admin: Pubkey,
    pub old_reward_rate_per_second: u64,
    pub new_reward_rate_per_second: u64,
}

/// 池子暂停事件
#[event]
pub struct PoolPausedEvent {
    pub pool_state: Pubkey,
    pub admin: Pubkey,
}

/// 池子恢复事件
#[event]
pub struct PoolUnpausedEvent {
    pub pool_state: Pubkey,
    pub admin: Pubkey,
}

/// 懒结算首次确认预算耗尽时发出；实际耗尽时间可能早于本笔交易。
#[event]
pub struct RewardsExhaustedEvent {
    pub pool_state: Pubkey,
    pub exhausted_at: i64,
}

/// 管理员转移提议事件
#[event]
pub struct AdminTransferProposedEvent {
    pub pool_state: Pubkey,
    pub current_admin: Pubkey,
    pub proposed_admin: Pubkey,
}

/// 管理员转移完成事件
#[event]
pub struct AdminTransferredEvent {
    pub pool_state: Pubkey,
    pub old_admin: Pubkey,
    pub new_admin: Pubkey,
}

/// 紧急取回事件
#[event]
pub struct EmergencyWithdrawEvent {
    pub pool_state: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
    pub timestamp: i64,
}

/// 池子关闭事件
#[event]
pub struct PoolClosedEvent {
    pub pool_state: Pubkey,
    pub admin: Pubkey,
}

/// 永久停发并进入清算期；此时尚未销毁池账户。
#[event]
pub struct PoolClosingEvent {
    pub pool_state: Pubkey,
    pub admin: Pubkey,
    pub timestamp: i64,
}

/// 管理员取回奖励事件
#[event]
pub struct RewardWithdrawnEvent {
    pub pool_state: Pubkey,
    pub reward_config: Pubkey,
    pub admin: Pubkey,
    pub amount: u64,
}

/// 最终清算时由管理员回收未记账的奖励金库余额。
#[event]
pub struct RewardSurplusRecoveredEvent {
    pub pool_state: Pubkey,
    pub reward_config: Pubkey,
    pub reward_mint: Pubkey,
    pub admin: Pubkey,
    pub destination: Pubkey,
    pub amount: u64,
}

/// 最终销户时由管理员回收未记账的质押金库余额。
#[event]
pub struct StakingSurplusRecoveredEvent {
    pub pool_state: Pubkey,
    pub staking_mint: Pubkey,
    pub admin: Pubkey,
    pub destination: Pubkey,
    pub amount: u64,
}

/// 用户奖励条目初始化事件
#[event]
pub struct UserRewardEntryCreatedEvent {
    pub user: Pubkey,
    pub reward_config: Pubkey,
    pub user_reward_entry: Pubkey,
}

#[event]
pub struct UserRewardEntryClosedEvent {
    pub pool_state: Pubkey,
    pub user: Pubkey,
    pub reward_config: Pubkey,
}

#[event]
pub struct UserStakeClosedEvent {
    pub pool_state: Pubkey,
    pub user: Pubkey,
}

/// Boost 配置更新事件
#[event]
pub struct BoostConfigUpdatedEvent {
    pub pool_state: Pubkey,
    pub admin: Pubkey,
    pub max_boost_bps: u32,
    pub boost_max_period: i64,
}
