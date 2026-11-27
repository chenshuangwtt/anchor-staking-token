use anchor_lang::prelude::*;

/// PoolState — 池子状态账户
///
/// 存储质押池的配置和运行时状态。
/// 奖励相关配置拆分到独立的 RewardConfig 账户，支持多种奖励 token。
#[account]
pub struct PoolState {
    pub admin: Pubkey,
    pub staking_mint: Pubkey,
    pub staking_vault: Pubkey,
    pub vault_authority_bump: u8,
    pub total_staked: u64,
    pub paused: bool,
    /// 奖励预算耗尽是独立于管理员暂停的状态；补款不会自动清除。
    pub rewards_exhausted: bool,
    pub exhausted_at: i64,
    pub min_stake_duration: i64,
    pub pending_admin: Pubkey,
    pub reward_count: u8,
    /// 旧版连续 Boost 配置，保留账户兼容字段，固定档位不再读取。
    pub max_boost_bps: u32,
    /// 旧版连续 Boost 周期，固定档位不再读取。
    pub boost_max_period: i64,
    /// 所有用户的 boosted_amount 之和
    pub total_boosted_shares: u64,
    /// P2-B：不可逆的清算期标记，优先于暂停和预算耗尽。
    pub closing: bool,
    /// 尚未关闭的用户账户数量，供 Finalize 链上校验。
    pub open_user_stakes: u32,
    pub open_reward_entries: u32,
}

impl PoolState {
    pub const LEN: usize = 32 + 32 + 32 + 1 + 8 + 1 + 1 + 8 + 8 + 32 + 1 + 4 + 8 + 8 + 1 + 4 + 4;

    pub fn ready_to_finalize(&self) -> bool {
        self.closing
            && self.total_staked == 0
            && self.total_boosted_shares == 0
            && self.reward_count == 0
            && self.open_user_stakes == 0
            && self.open_reward_entries == 0
    }
}

/// RewardConfig — 每种奖励 token 的配置账户
///
/// PDA seeds: ["reward_config", pool.key(), reward_mint.key()]
/// 每个池子可以有多个 RewardConfig，每个对应一种奖励 token。
#[account]
pub struct RewardConfig {
    pub pool: Pubkey,
    pub reward_mint: Pubkey,
    pub reward_vault: Pubkey,
    pub reward_rate_per_second: u64,
    pub acc_reward_per_share: u128,
    pub last_reward_time: i64,
    /// 尚未释放的已授权资金；直接转入 vault 的 token 不计入此项。
    pub free_budget: u64,
    /// 已释放但尚未支付的资金，包含尚不能领取的取整余量。
    pub reserved_unclaimed: u64,
    /// 已结算到各用户 Pending、但尚未领取的总额。
    pub settled_pending_total: u64,
    pub emitted_total: u128,
    pub paid_total: u128,
    pub forfeited_total: u128,
    /// 全池份额归零后回收的索引取整余量。
    pub dust_reclaimed_total: u128,
    pub bump: u8,
}

impl RewardConfig {
    pub const LEN: usize = 32 + 32 + 32 + 8 + 16 + 8 + 8 + 8 + 8 + 16 + 16 + 16 + 16 + 1;
}

/// UserStake — 用户质押状态账户
///
/// PDA seeds: ["user_stake", pool.key(), user.key()]
/// 只记录质押金额，奖励信息拆分到 UserRewardEntry。
#[account]
pub struct UserStake {
    pub user: Pubkey,
    pub pool: Pubkey,
    pub amount: u64,
    pub last_stake_time: i64,
    /// 旧版时间字段，固定档位不依赖此字段。
    pub initial_stake_time: i64,
    /// 固定锁仓档位与当前解锁时刻；到期后倍率不自动下降。
    pub lock_duration: i64,
    pub unlock_time: i64,
    pub boost_bps: u32,
    pub boosted_shares: u64,
    pub bump: u8,
}

impl UserStake {
    pub const LEN: usize = 32 + 32 + 8 + 8 + 8 + 8 + 8 + 4 + 8 + 1;
}

/// UserRewardEntry — 用户在某种奖励 token 上的记账账户
///
/// PDA seeds: ["user_reward", user.key(), reward_config.key()]
/// 每个用户在每个 RewardConfig 上有唯一的一个 UserRewardEntry。
#[account]
pub struct UserRewardEntry {
    pub user: Pubkey,
    pub reward_config: Pubkey,
    /// 精确债务分子：boosted_shares × acc_reward_per_share，不提前除以 SCALE。
    pub reward_debt: u128,
    /// 历次结算未满一个奖励最小单位的分子余量，范围 [0, SCALE)。
    pub reward_fraction: u64,
    pub pending_reward: u64,
    pub bump: u8,
}

impl UserRewardEntry {
    pub const LEN: usize = 32 + 32 + 16 + 8 + 8 + 1;
}
