use anchor_lang::prelude::*;

mod errors;
mod events;
mod helpers;
mod instructions;
mod state;

use instructions::*;

declare_id!("622xVyjYR8WRx4WcsoFhonE46PmVfcszreZ1nTA12Rnz");

/// vault_authority PDA 的种子前缀
const VAULT_AUTHORITY_SEED: &[u8] = b"vault_authority";

/// user_stake PDA 的种子前缀
const USER_STAKE_SEED: &[u8] = b"user_stake";

/// reward_config PDA 的种子前缀
const REWARD_CONFIG_SEED: &[u8] = b"reward_config";

/// user_reward PDA 的种子前缀
const USER_REWARD_SEED: &[u8] = b"user_reward";

#[program]
pub mod anchor_staking_token {
    use super::*;

    // ── 池子生命周期 ──────────────────────────────────────────────────

    pub fn initialize_pool(ctx: Context<InitializePool>, min_stake_duration: i64) -> Result<()> {
        instructions::initialize::handler(ctx, min_stake_duration)
    }

    pub fn close_pool(ctx: Context<ClosePool>) -> Result<()> {
        instructions::admin::close_pool(ctx)
    }

    pub fn begin_close<'info>(ctx: Context<'_, '_, 'info, 'info, BeginClose<'info>>) -> Result<()> {
        instructions::admin::begin_close(ctx)
    }

    pub fn close_user_reward_entry(ctx: Context<CloseUserRewardEntry>) -> Result<()> {
        instructions::settlement::close_user_reward_entry(ctx)
    }

    pub fn close_user_stake(ctx: Context<CloseUserStake>) -> Result<()> {
        instructions::settlement::close_user_stake(ctx)
    }

    // ── 奖励配置管理 ──────────────────────────────────────────────────

    pub fn add_reward<'info>(
        ctx: Context<'_, '_, 'info, 'info, AddReward<'info>>,
        reward_rate_per_second: u64,
    ) -> Result<()> {
        instructions::reward::add_reward(ctx, reward_rate_per_second)
    }

    pub fn remove_reward<'info>(
        ctx: Context<'_, '_, 'info, 'info, RemoveReward<'info>>,
    ) -> Result<()> {
        instructions::reward::remove_reward(ctx)
    }

    pub fn update_reward_rate<'info>(
        ctx: Context<'_, '_, 'info, 'info, UpdateRewardRate<'info>>,
        new_reward_rate_per_second: u64,
    ) -> Result<()> {
        instructions::admin::update_reward_rate(ctx, new_reward_rate_per_second)
    }

    pub fn fund_reward_vault<'info>(
        ctx: Context<'_, '_, 'info, 'info, FundRewardVault<'info>>,
        amount: u64,
    ) -> Result<()> {
        instructions::fund::handler(ctx, amount)
    }

    pub fn withdraw_reward<'info>(
        ctx: Context<'_, '_, 'info, 'info, WithdrawReward<'info>>,
        amount: u64,
    ) -> Result<()> {
        instructions::admin::withdraw_reward(ctx, amount)
    }

    // ── 用户操作 ──────────────────────────────────────────────────────

    pub fn stake<'info>(
        ctx: Context<'_, '_, 'info, 'info, Stake<'info>>,
        amount: u64,
    ) -> Result<()> {
        instructions::stake::handler(ctx, amount)
    }

    pub fn stake_with_lock<'info>(
        ctx: Context<'_, '_, 'info, 'info, Stake<'info>>,
        amount: u64,
        lock_duration: i64,
    ) -> Result<()> {
        instructions::stake::handler_with_lock(ctx, amount, lock_duration)
    }

    pub fn unstake<'info>(
        ctx: Context<'_, '_, 'info, 'info, Unstake<'info>>,
        amount: u64,
    ) -> Result<()> {
        instructions::unstake::handler(ctx, amount)
    }

    pub fn claim_reward<'info>(
        ctx: Context<'_, '_, 'info, 'info, ClaimReward<'info>>,
    ) -> Result<()> {
        instructions::claim::handler(ctx)
    }

    pub fn emergency_withdraw<'info>(
        ctx: Context<'_, '_, 'info, 'info, EmergencyWithdraw<'info>>,
    ) -> Result<()> {
        instructions::emergency::handler(ctx)
    }

    pub fn init_user_reward(ctx: Context<InitUserReward>) -> Result<()> {
        instructions::init_user_reward::handler(ctx)
    }

    // ── 池子管理 ──────────────────────────────────────────────────────

    pub fn pause<'info>(ctx: Context<'_, '_, 'info, 'info, Pause<'info>>) -> Result<()> {
        instructions::admin::pause(ctx)
    }

    pub fn unpause<'info>(ctx: Context<'_, '_, 'info, 'info, Unpause<'info>>) -> Result<()> {
        instructions::admin::unpause(ctx)
    }

    pub fn transfer_admin(ctx: Context<TransferAdmin>, new_admin: Pubkey) -> Result<()> {
        instructions::admin::transfer_admin(ctx, new_admin)
    }

    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        instructions::admin::accept_admin(ctx)
    }

    pub fn update_boost_config(
        ctx: Context<UpdateBoostConfig>,
        max_boost_bps: u32,
        boost_max_period: i64,
    ) -> Result<()> {
        instructions::admin::update_boost_config(ctx, max_boost_bps, boost_max_period)
    }
}
