use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::errors::StakingError;
use crate::events::ClaimEvent;
use crate::helpers::{settle_user_reward, sync_named_rewards};
use crate::state::{PoolState, RewardConfig, UserRewardEntry, UserStake};
use crate::{REWARD_CONFIG_SEED, USER_REWARD_SEED, USER_STAKE_SEED, VAULT_AUTHORITY_SEED};

/// claim_reward — 用户领取指定奖励 token 的待领取奖励
///
/// 流程：结算奖励 → 检查余额 → CPI 转账 → 清空 pending_reward
pub fn handler<'info>(ctx: Context<'_, '_, 'info, 'info, ClaimReward<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let pool_key = ctx.accounts.pool_state.key();

    // 结算池子级别奖励
    sync_named_rewards(
        &mut ctx.accounts.pool_state,
        &mut ctx.accounts.reward_config,
        ctx.remaining_accounts,
        now,
    )?;

    // 结算用户奖励（使用 boosted_amount）
    let boosted_amount = ctx.accounts.user_stake.boosted_shares;
    let newly_earned = settle_user_reward(
        boosted_amount,
        &mut ctx.accounts.user_reward_entry,
        ctx.accounts.reward_config.acc_reward_per_share,
    )?;
    ctx.accounts.reward_config.settled_pending_total = ctx
        .accounts
        .reward_config
        .settled_pending_total
        .checked_add(newly_earned)
        .ok_or(StakingError::MathOverflow)?;

    let reward_amount = ctx.accounts.user_reward_entry.pending_reward;
    require!(reward_amount > 0, StakingError::NoRewardsToClaim);
    require!(
        ctx.accounts.reward_config.reserved_unclaimed >= reward_amount,
        StakingError::InsufficientRewardVaultBalance
    );
    let accounted = (ctx.accounts.reward_config.free_budget as u128)
        .checked_add(ctx.accounts.reward_config.reserved_unclaimed as u128)
        .ok_or(StakingError::MathOverflow)?;
    require!(
        (ctx.accounts.reward_vault.amount as u128) >= accounted,
        StakingError::InsufficientRewardVaultBalance
    );

    // CPI 转账：奖励金库 → 用户钱包（PDA 签名）
    let signer_seeds: &[&[&[u8]]] = &[&[
        VAULT_AUTHORITY_SEED,
        pool_key.as_ref(),
        &[ctx.accounts.pool_state.vault_authority_bump],
    ]];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.reward_vault.to_account_info(),
                to: ctx.accounts.user_reward_token_account.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            signer_seeds,
        ),
        reward_amount,
    )?;

    ctx.accounts.user_reward_entry.pending_reward = 0;
    ctx.accounts.reward_config.reserved_unclaimed = ctx
        .accounts
        .reward_config
        .reserved_unclaimed
        .checked_sub(reward_amount)
        .ok_or(StakingError::MathOverflow)?;
    ctx.accounts.reward_config.settled_pending_total = ctx
        .accounts
        .reward_config
        .settled_pending_total
        .checked_sub(reward_amount)
        .ok_or(StakingError::MathOverflow)?;
    ctx.accounts.reward_config.paid_total = ctx
        .accounts
        .reward_config
        .paid_total
        .checked_add(reward_amount as u128)
        .ok_or(StakingError::MathOverflow)?;

    emit!(ClaimEvent {
        pool_state: pool_key,
        user: ctx.accounts.user.key(),
        reward_mint: ctx.accounts.reward_mint.key(),
        amount: reward_amount,
        timestamp: now,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct ClaimReward<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut)]
    pub pool_state: Account<'info, PoolState>,
    pub reward_mint: Account<'info, anchor_spl::token::Mint>,
    /// CHECK: PDA authority
    #[account(
        seeds = [VAULT_AUTHORITY_SEED, pool_state.key().as_ref()],
        bump = pool_state.vault_authority_bump
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [USER_STAKE_SEED, pool_state.key().as_ref(), user.key().as_ref()],
        bump = user_stake.bump,
        constraint = user_stake.user == user.key() @ StakingError::InvalidUserStake
    )]
    pub user_stake: Account<'info, UserStake>,
    #[account(
        mut,
        seeds = [REWARD_CONFIG_SEED, pool_state.key().as_ref(), reward_mint.key().as_ref()],
        bump = reward_config.bump,
        constraint = reward_config.pool == pool_state.key() @ StakingError::InvalidRewardConfig
    )]
    pub reward_config: Box<Account<'info, RewardConfig>>,
    #[account(
        mut,
        seeds = [USER_REWARD_SEED, user.key().as_ref(), reward_config.key().as_ref()],
        bump = user_reward_entry.bump,
        constraint = user_reward_entry.user == user.key() @ StakingError::InvalidUserRewardEntry
    )]
    pub user_reward_entry: Box<Account<'info, UserRewardEntry>>,
    #[account(
        mut,
        constraint = reward_vault.key() == reward_config.reward_vault @ StakingError::InvalidRewardVault,
        constraint = reward_vault.owner == vault_authority.key() @ StakingError::InvalidVaultAuthority
    )]
    pub reward_vault: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        constraint = user_reward_token_account.mint == reward_config.reward_mint @ StakingError::InvalidRewardMint,
        constraint = user_reward_token_account.owner == user.key() @ StakingError::InvalidTokenOwner
    )]
    pub user_reward_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
