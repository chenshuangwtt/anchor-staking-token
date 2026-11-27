use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::Token;

use crate::events::PoolInitializedEvent;
use crate::state::PoolState;
use crate::VAULT_AUTHORITY_SEED;

/// initialize_pool — 创建新的质押池子
///
/// 只初始化池子和质押金库，奖励通过 add_reward 单独添加。
pub fn handler(ctx: Context<InitializePool>, min_stake_duration: i64) -> Result<()> {
    require!(
        min_stake_duration >= 0,
        crate::errors::StakingError::InvalidAmount
    );
    // 上限 365 天，防止资金被无限期锁定
    const MAX_STAKE_DURATION: i64 = 365 * 86400;
    require!(
        min_stake_duration <= MAX_STAKE_DURATION,
        crate::errors::StakingError::InvalidAmount
    );

    let pool = &mut ctx.accounts.pool_state;
    pool.admin = ctx.accounts.admin.key();
    pool.staking_mint = ctx.accounts.staking_mint.key();
    pool.staking_vault = ctx.accounts.staking_vault.key();
    pool.vault_authority_bump = ctx.bumps.vault_authority;
    pool.total_staked = 0;
    pool.paused = false;
    pool.rewards_exhausted = false;
    pool.exhausted_at = 0;
    pool.min_stake_duration = min_stake_duration;
    pool.pending_admin = Pubkey::default();
    pool.reward_count = 0;
    pool.max_boost_bps = 10000; // 默认无 boost（1x）
    pool.boost_max_period = 0;
    pool.total_boosted_shares = 0;
    pool.closing = false;
    pool.open_user_stakes = 0;
    pool.open_reward_entries = 0;

    emit!(PoolInitializedEvent {
        pool_state: pool.key(),
        admin: pool.admin,
        staking_mint: pool.staking_mint,
        staking_vault: pool.staking_vault,
        min_stake_duration,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct InitializePool<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + PoolState::LEN)]
    pub pool_state: Account<'info, PoolState>,
    pub staking_mint: Account<'info, anchor_spl::token::Mint>,
    /// CHECK: PDA authority
    #[account(
        seeds = [VAULT_AUTHORITY_SEED, pool_state.key().as_ref()],
        bump
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        init,
        payer = admin,
        associated_token::mint = staking_mint,
        associated_token::authority = vault_authority
    )]
    pub staking_vault: Account<'info, anchor_spl::token::TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}
