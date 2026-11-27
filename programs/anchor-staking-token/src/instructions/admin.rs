use anchor_lang::prelude::*;
use anchor_spl::token::{self, CloseAccount, Token, TokenAccount, Transfer};

use crate::errors::StakingError;
use crate::events::*;
use crate::helpers::{
    mark_exhausted_if_unfunded, resume_rewards, sync_named_rewards, sync_remaining_rewards,
};
use crate::state::{PoolState, RewardConfig};
use crate::{REWARD_CONFIG_SEED, VAULT_AUTHORITY_SEED};

// ─── UpdateRewardRate ────────────────────────────────────────────────────

/// 修改指定奖励配置的费率
pub fn update_reward_rate<'info>(
    ctx: Context<'_, '_, 'info, 'info, UpdateRewardRate<'info>>,
    new_reward_rate_per_second: u64,
) -> Result<()> {
    require!(!ctx.accounts.pool_state.closing, StakingError::PoolClosing);
    let now = Clock::get()?.unix_timestamp;
    sync_named_rewards(
        &mut ctx.accounts.pool_state,
        &mut ctx.accounts.reward_config,
        ctx.remaining_accounts,
        now,
    )?;

    let old_rate = ctx.accounts.reward_config.reward_rate_per_second;
    ctx.accounts.reward_config.reward_rate_per_second = new_reward_rate_per_second;
    mark_exhausted_if_unfunded(
        &mut ctx.accounts.pool_state,
        &ctx.accounts.reward_config,
        now,
    );

    emit!(RewardRateUpdatedEvent {
        pool_state: ctx.accounts.pool_state.key(),
        reward_config: ctx.accounts.reward_config.key(),
        admin: ctx.accounts.admin.key(),
        old_reward_rate_per_second: old_rate,
        new_reward_rate_per_second,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct UpdateRewardRate<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
    pub pool_state: Account<'info, PoolState>,
    #[account(
        mut,
        seeds = [REWARD_CONFIG_SEED, pool_state.key().as_ref(), reward_config.reward_mint.key().as_ref()],
        bump = reward_config.bump,
        constraint = reward_config.pool == pool_state.key() @ StakingError::InvalidRewardConfig
    )]
    pub reward_config: Account<'info, RewardConfig>,
}

// ─── Pause / Unpause ─────────────────────────────────────────────────────

pub fn pause<'info>(ctx: Context<'_, '_, 'info, 'info, Pause<'info>>) -> Result<()> {
    require!(!ctx.accounts.pool_state.closing, StakingError::PoolClosing);
    require!(!ctx.accounts.pool_state.paused, StakingError::AlreadyPaused);
    let now = Clock::get()?.unix_timestamp;
    sync_remaining_rewards(&mut ctx.accounts.pool_state, ctx.remaining_accounts, now)?;
    ctx.accounts.pool_state.paused = true;
    emit!(PoolPausedEvent {
        pool_state: ctx.accounts.pool_state.key(),
        admin: ctx.accounts.admin.key(),
    });
    Ok(())
}

#[derive(Accounts)]
pub struct Pause<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
    pub pool_state: Account<'info, PoolState>,
}

pub fn unpause<'info>(ctx: Context<'_, '_, 'info, 'info, Unpause<'info>>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    resume_rewards(&mut ctx.accounts.pool_state, ctx.remaining_accounts, now)?;
    emit!(PoolUnpausedEvent {
        pool_state: ctx.accounts.pool_state.key(),
        admin: ctx.accounts.admin.key(),
    });
    Ok(())
}

#[derive(Accounts)]
pub struct Unpause<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
    pub pool_state: Account<'info, PoolState>,
}

// ─── TransferAdmin / AcceptAdmin ─────────────────────────────────────────

pub fn transfer_admin(ctx: Context<TransferAdmin>, new_admin: Pubkey) -> Result<()> {
    require!(new_admin != Pubkey::default(), StakingError::InvalidAdmin);

    ctx.accounts.pool_state.pending_admin = new_admin;

    emit!(AdminTransferProposedEvent {
        pool_state: ctx.accounts.pool_state.key(),
        current_admin: ctx.accounts.admin.key(),
        proposed_admin: new_admin,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct TransferAdmin<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
    pub pool_state: Account<'info, PoolState>,
}

pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
    let pool = &mut ctx.accounts.pool_state;
    let new_admin = ctx.accounts.new_admin.key();
    require!(pool.pending_admin == new_admin, StakingError::Unauthorized);

    let old_admin = pool.admin;
    pool.admin = new_admin;
    pool.pending_admin = Pubkey::default();

    emit!(AdminTransferredEvent {
        pool_state: pool.key(),
        old_admin,
        new_admin,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(mut)]
    pub pool_state: Account<'info, PoolState>,
}

// ─── ClosePool ───────────────────────────────────────────────────────────

/// 先按当前链上时间结算所有奖励，再永久进入清算期。
pub fn begin_close<'info>(ctx: Context<'_, '_, 'info, 'info, BeginClose<'info>>) -> Result<()> {
    require!(
        !ctx.accounts.pool_state.closing,
        StakingError::AlreadyClosing
    );
    let now = Clock::get()?.unix_timestamp;
    sync_remaining_rewards(&mut ctx.accounts.pool_state, ctx.remaining_accounts, now)?;
    ctx.accounts.pool_state.closing = true;
    emit!(PoolClosingEvent {
        pool_state: ctx.accounts.pool_state.key(),
        admin: ctx.accounts.admin.key(),
        timestamp: now,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct BeginClose<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
    pub pool_state: Account<'info, PoolState>,
}

/// 关闭池子
/// 前提：本金与全部用户账户已清算，所有奖励配置已移除。
/// 原子回收质押金库的外部转入款，再关闭金库和池账户。
pub fn close_pool(ctx: Context<ClosePool>) -> Result<()> {
    require!(ctx.accounts.pool_state.closing, StakingError::PoolNotClosed);
    require!(
        ctx.accounts.pool_state.open_user_stakes == 0
            && ctx.accounts.pool_state.open_reward_entries == 0,
        StakingError::OutstandingUserAccounts
    );
    require!(
        ctx.accounts.pool_state.ready_to_finalize(),
        StakingError::PoolNotClosed
    );
    require!(
        ctx.accounts.pool_state.total_staked == 0,
        StakingError::PoolNotClosed
    );
    require!(
        ctx.accounts.pool_state.reward_count == 0,
        StakingError::PoolNotClosed
    );
    require!(
        ctx.accounts.pool_state.total_boosted_shares == 0,
        StakingError::PoolNotClosed
    );

    let pool_key = ctx.accounts.pool_state.key();
    let bump = ctx.accounts.pool_state.vault_authority_bump;

    // 关闭 staking vault ATA，租金返还给 admin
    let signer_seeds: &[&[&[u8]]] = &[&[VAULT_AUTHORITY_SEED, pool_key.as_ref(), &[bump]]];
    let surplus = ctx.accounts.staking_vault.amount;
    if surplus > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.staking_vault.to_account_info(),
                    to: ctx.accounts.admin_staking_token_account.to_account_info(),
                    authority: ctx.accounts.vault_authority.to_account_info(),
                },
                signer_seeds,
            ),
            surplus,
        )?;
        emit!(StakingSurplusRecoveredEvent {
            pool_state: pool_key,
            staking_mint: ctx.accounts.pool_state.staking_mint,
            admin: ctx.accounts.admin.key(),
            destination: ctx.accounts.admin_staking_token_account.key(),
            amount: surplus,
        });
    }
    token::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program.to_account_info(),
        CloseAccount {
            account: ctx.accounts.staking_vault.to_account_info(),
            destination: ctx.accounts.admin.to_account_info(),
            authority: ctx.accounts.vault_authority.to_account_info(),
        },
        signer_seeds,
    ))?;

    emit!(PoolClosedEvent {
        pool_state: pool_key,
        admin: ctx.accounts.admin.key(),
    });

    Ok(())
}

#[derive(Accounts)]
pub struct ClosePool<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized, close = admin)]
    pub pool_state: Account<'info, PoolState>,
    /// CHECK: PDA authority
    #[account(
        seeds = [crate::VAULT_AUTHORITY_SEED, pool_state.key().as_ref()],
        bump = pool_state.vault_authority_bump
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        constraint = staking_vault.key() == pool_state.staking_vault @ StakingError::InvalidStakingVault,
        constraint = staking_vault.owner == vault_authority.key() @ StakingError::InvalidVaultAuthority,
        constraint = staking_vault.mint == pool_state.staking_mint @ StakingError::InvalidStakingMint
    )]
    pub staking_vault: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = admin_staking_token_account.mint == pool_state.staking_mint @ StakingError::InvalidStakingMint,
        constraint = admin_staking_token_account.owner == admin.key() @ StakingError::InvalidTokenOwner
    )]
    pub admin_staking_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

// ─── WithdrawReward ─────────────────────────────────────────────────────

/// 管理员取回指定奖励金库中的剩余 token
pub fn withdraw_reward<'info>(
    ctx: Context<'_, '_, 'info, 'info, WithdrawReward<'info>>,
    amount: u64,
) -> Result<()> {
    require!(amount > 0, StakingError::InvalidAmount);
    let now = Clock::get()?.unix_timestamp;
    sync_named_rewards(
        &mut ctx.accounts.pool_state,
        &mut ctx.accounts.reward_config,
        ctx.remaining_accounts,
        now,
    )?;
    require!(
        ctx.accounts.reward_config.free_budget >= amount,
        StakingError::InsufficientRewardVaultBalance
    );
    let accounted = (ctx.accounts.reward_config.free_budget as u128)
        .checked_add(ctx.accounts.reward_config.reserved_unclaimed as u128)
        .ok_or(StakingError::MathOverflow)?;
    require!(
        (ctx.accounts.reward_vault.amount as u128) >= accounted,
        StakingError::InsufficientRewardVaultBalance
    );

    let pool_key = ctx.accounts.pool_state.key();
    let bump = ctx.accounts.pool_state.vault_authority_bump;

    let signer_seeds: &[&[&[u8]]] = &[&[VAULT_AUTHORITY_SEED, pool_key.as_ref(), &[bump]]];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.reward_vault.to_account_info(),
                to: ctx.accounts.admin_reward_token_account.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
    )?;
    ctx.accounts.reward_config.free_budget = ctx
        .accounts
        .reward_config
        .free_budget
        .checked_sub(amount)
        .ok_or(StakingError::MathOverflow)?;
    mark_exhausted_if_unfunded(
        &mut ctx.accounts.pool_state,
        &ctx.accounts.reward_config,
        now,
    );

    emit!(RewardWithdrawnEvent {
        pool_state: pool_key,
        reward_config: ctx.accounts.reward_config.key(),
        admin: ctx.accounts.admin.key(),
        amount,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct WithdrawReward<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
    pub pool_state: Account<'info, PoolState>,
    /// CHECK: PDA authority
    #[account(
        seeds = [VAULT_AUTHORITY_SEED, pool_state.key().as_ref()],
        bump = pool_state.vault_authority_bump
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [REWARD_CONFIG_SEED, pool_state.key().as_ref(), reward_config.reward_mint.key().as_ref()],
        bump = reward_config.bump,
        constraint = reward_config.pool == pool_state.key() @ StakingError::InvalidRewardConfig
    )]
    pub reward_config: Account<'info, RewardConfig>,
    #[account(
        mut,
        constraint = reward_vault.key() == reward_config.reward_vault @ StakingError::InvalidRewardVault,
        constraint = reward_vault.owner == vault_authority.key() @ StakingError::InvalidVaultAuthority
    )]
    pub reward_vault: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = admin_reward_token_account.mint == reward_config.reward_mint @ StakingError::InvalidRewardMint,
        constraint = admin_reward_token_account.owner == admin.key() @ StakingError::InvalidTokenOwner
    )]
    pub admin_reward_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

// ─── UpdateBoostConfig ─────────────────────────────────────────────────

/// 管理员更新池子的 boost 配置
pub fn update_boost_config(
    ctx: Context<UpdateBoostConfig>,
    max_boost_bps: u32,
    boost_max_period: i64,
) -> Result<()> {
    require!(!ctx.accounts.pool_state.closing, StakingError::PoolClosing);
    // 保留旧指令的 ABI，但固定档位不再使用池级连续增长参数。
    require!(
        max_boost_bps == 10_000 && boost_max_period == 0,
        StakingError::InvalidBoostConfig
    );
    // 只有无人质押时才能修改 boost 配置，避免 total_boosted_shares 与实际值不一致
    require!(
        ctx.accounts.pool_state.total_staked == 0,
        StakingError::PoolNotClosed
    );

    let pool = &mut ctx.accounts.pool_state;
    pool.max_boost_bps = max_boost_bps;
    pool.boost_max_period = boost_max_period;

    emit!(BoostConfigUpdatedEvent {
        pool_state: pool.key(),
        admin: ctx.accounts.admin.key(),
        max_boost_bps,
        boost_max_period,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct UpdateBoostConfig<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
    pub pool_state: Account<'info, PoolState>,
}
