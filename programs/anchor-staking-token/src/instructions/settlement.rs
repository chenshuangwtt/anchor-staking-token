use anchor_lang::prelude::*;

use crate::errors::StakingError;
use crate::events::{UserRewardEntryClosedEvent, UserStakeClosedEvent};
use crate::state::{PoolState, RewardConfig, UserRewardEntry, UserStake};
use crate::{REWARD_CONFIG_SEED, USER_REWARD_SEED, USER_STAKE_SEED};

/// 奖励已领取且本金已退出后，由用户收回奖励条目的租金。
pub fn close_user_reward_entry(ctx: Context<CloseUserRewardEntry>) -> Result<()> {
    require!(ctx.accounts.pool_state.closing, StakingError::PoolNotClosed);
    let stake_info = ctx.accounts.user_stake.to_account_info();
    if stake_info.owner == &crate::ID {
        let stake = UserStake::try_deserialize(&mut &stake_info.try_borrow_data()?[..])?;
        require!(
            stake.user == ctx.accounts.user.key()
                && stake.pool == ctx.accounts.pool_state.key()
                && stake.amount == 0
                && stake.boosted_shares == 0,
            StakingError::UnsettledUserAccount
        );
    } else {
        require!(
            stake_info.owner == &anchor_lang::system_program::ID && stake_info.data_is_empty(),
            StakingError::InvalidUserStake
        );
    }
    let entry = &ctx.accounts.user_reward_entry;
    require!(
        entry.pending_reward == 0 && entry.reward_fraction == 0 && entry.reward_debt == 0,
        StakingError::UnsettledUserAccount
    );
    ctx.accounts.pool_state.open_reward_entries = ctx
        .accounts
        .pool_state
        .open_reward_entries
        .checked_sub(1)
        .ok_or(StakingError::MathOverflow)?;
    emit!(UserRewardEntryClosedEvent {
        pool_state: ctx.accounts.pool_state.key(),
        user: ctx.accounts.user.key(),
        reward_config: ctx.accounts.reward_config.key(),
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CloseUserRewardEntry<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut)]
    pub pool_state: Account<'info, PoolState>,
    #[account(
        seeds = [USER_STAKE_SEED, pool_state.key().as_ref(), user.key().as_ref()],
        bump
    )]
    /// CHECK: PDA、owner 和可选账户内容在 handler 中验证。
    pub user_stake: UncheckedAccount<'info>,
    #[account(
        seeds = [REWARD_CONFIG_SEED, pool_state.key().as_ref(), reward_config.reward_mint.as_ref()],
        bump = reward_config.bump,
        constraint = reward_config.pool == pool_state.key() @ StakingError::InvalidRewardConfig
    )]
    pub reward_config: Account<'info, RewardConfig>,
    #[account(
        mut,
        close = user,
        seeds = [USER_REWARD_SEED, user.key().as_ref(), reward_config.key().as_ref()],
        bump = user_reward_entry.bump,
        constraint = user_reward_entry.user == user.key() && user_reward_entry.reward_config == reward_config.key() @ StakingError::InvalidUserRewardEntry
    )]
    pub user_reward_entry: Account<'info, UserRewardEntry>,
}

/// 全池奖励条目均关闭后，空仓位用户才能收回 UserStake 租金。
pub fn close_user_stake(ctx: Context<CloseUserStake>) -> Result<()> {
    require!(ctx.accounts.pool_state.closing, StakingError::PoolNotClosed);
    require!(
        ctx.accounts.pool_state.open_reward_entries == 0,
        StakingError::OutstandingUserAccounts
    );
    require!(
        ctx.accounts.user_stake.amount == 0 && ctx.accounts.user_stake.boosted_shares == 0,
        StakingError::UnsettledUserAccount
    );
    ctx.accounts.pool_state.open_user_stakes = ctx
        .accounts
        .pool_state
        .open_user_stakes
        .checked_sub(1)
        .ok_or(StakingError::MathOverflow)?;
    emit!(UserStakeClosedEvent {
        pool_state: ctx.accounts.pool_state.key(),
        user: ctx.accounts.user.key(),
    });
    Ok(())
}

#[derive(Accounts)]
pub struct CloseUserStake<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut)]
    pub pool_state: Account<'info, PoolState>,
    #[account(
        mut,
        close = user,
        seeds = [USER_STAKE_SEED, pool_state.key().as_ref(), user.key().as_ref()],
        bump = user_stake.bump,
        constraint = user_stake.user == user.key() && user_stake.pool == pool_state.key() @ StakingError::InvalidUserStake
    )]
    pub user_stake: Account<'info, UserStake>,
}
