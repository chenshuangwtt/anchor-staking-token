use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, CloseAccount, Token, TokenAccount, Transfer};

use crate::errors::StakingError;
use crate::events::{RewardAddedEvent, RewardRemovedEvent, RewardSurplusRecoveredEvent};
use crate::helpers::{sync_named_rewards, sync_remaining_rewards};
use crate::state::{PoolState, RewardConfig};
use crate::{REWARD_CONFIG_SEED, VAULT_AUTHORITY_SEED};

/// add_reward — 管理员为池子添加新的奖励 token
///
/// 创建 RewardConfig PDA，初始化奖励金库 ATA。
/// pool_state.reward_count 自增。
pub fn add_reward<'info>(
    ctx: Context<'_, '_, 'info, 'info, AddReward<'info>>,
    reward_rate_per_second: u64,
) -> Result<()> {
    require!(!ctx.accounts.pool_state.closing, StakingError::PoolClosing);
    // 相同 mint 的 ATA 会与质押金库重合，无法隔离本金和奖励预算。
    require!(
        ctx.accounts.reward_mint.key() != ctx.accounts.pool_state.staking_mint,
        StakingError::InvalidRewardMint
    );
    let now = Clock::get()?.unix_timestamp;
    sync_remaining_rewards(&mut ctx.accounts.pool_state, ctx.remaining_accounts, now)?;
    let pool = &mut ctx.accounts.pool_state;
    let config = &mut ctx.accounts.reward_config;

    config.pool = pool.key();
    config.reward_mint = ctx.accounts.reward_mint.key();
    config.reward_vault = ctx.accounts.reward_vault.key();
    config.reward_rate_per_second = reward_rate_per_second;
    config.acc_reward_per_share = 0;
    config.last_reward_time = now;
    config.free_budget = 0;
    config.reserved_unclaimed = 0;
    config.settled_pending_total = 0;
    config.emitted_total = 0;
    config.paid_total = 0;
    config.forfeited_total = 0;
    config.dust_reclaimed_total = 0;
    config.bump = ctx.bumps.reward_config;

    require!(pool.reward_count < 10, StakingError::MaxRewardsReached);

    pool.reward_count = pool
        .reward_count
        .checked_add(1)
        .ok_or(StakingError::MathOverflow)?;
    if reward_rate_per_second > 0 && !pool.rewards_exhausted {
        pool.rewards_exhausted = true;
        pool.exhausted_at = now;
        emit!(crate::events::RewardsExhaustedEvent {
            pool_state: pool.key(),
            exhausted_at: now,
        });
    }

    emit!(RewardAddedEvent {
        pool_state: pool.key(),
        reward_config: config.key(),
        reward_mint: config.reward_mint,
        reward_vault: config.reward_vault,
        reward_rate_per_second,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct AddReward<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
    pub pool_state: Account<'info, PoolState>,
    pub reward_mint: Account<'info, anchor_spl::token::Mint>,
    /// CHECK: PDA authority
    #[account(
        seeds = [VAULT_AUTHORITY_SEED, pool_state.key().as_ref()],
        bump = pool_state.vault_authority_bump
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        init,
        payer = admin,
        associated_token::mint = reward_mint,
        associated_token::authority = vault_authority
    )]
    pub reward_vault: Account<'info, TokenAccount>,
    #[account(
        init,
        payer = admin,
        space = 8 + RewardConfig::LEN,
        seeds = [REWARD_CONFIG_SEED, pool_state.key().as_ref(), reward_mint.key().as_ref()],
        bump
    )]
    pub reward_config: Account<'info, RewardConfig>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

/// remove_reward — 管理员移除奖励 token
///
/// 清算完成后原子回收未记账余额，并关闭金库和 RewardConfig。
pub fn remove_reward<'info>(ctx: Context<'_, '_, 'info, 'info, RemoveReward<'info>>) -> Result<()> {
    require!(
        ctx.accounts.pool_state.open_reward_entries == 0,
        StakingError::OutstandingUserAccounts
    );
    require!(
        ctx.accounts.reward_config.free_budget == 0
            && ctx.accounts.reward_config.reserved_unclaimed == 0
            && ctx.accounts.reward_config.settled_pending_total == 0,
        StakingError::RewardVaultNotEmpty
    );
    // Closing 已永久停发；运营期仍须先将费率设为 0。
    require!(
        ctx.accounts.pool_state.closing || ctx.accounts.reward_config.reward_rate_per_second == 0,
        StakingError::InvalidAmount
    );

    let now = Clock::get()?.unix_timestamp;
    sync_named_rewards(
        &mut ctx.accounts.pool_state,
        &mut ctx.accounts.reward_config,
        ctx.remaining_accounts,
        now,
    )?;

    let surplus = ctx.accounts.reward_vault.amount;
    if surplus > 0 {
        let pool = &ctx.accounts.pool_state;
        require!(pool.closing, StakingError::PoolNotClosed);
        require!(
            pool.total_staked == 0 && pool.total_boosted_shares == 0,
            StakingError::PoolNotClosed
        );
        require!(
            pool.open_user_stakes == 0 && pool.open_reward_entries == 0,
            StakingError::OutstandingUserAccounts
        );
        // 已无用户账户且受保护账本归零，余额才可按未授权转入款处理。
        require!(
            ctx.accounts.reward_config.free_budget == 0
                && ctx.accounts.reward_config.reserved_unclaimed == 0
                && ctx.accounts.reward_config.settled_pending_total == 0,
            StakingError::RewardVaultNotEmpty
        );
        let settled = ctx
            .accounts
            .reward_config
            .paid_total
            .checked_add(ctx.accounts.reward_config.forfeited_total)
            .and_then(|amount| amount.checked_add(ctx.accounts.reward_config.dust_reclaimed_total))
            .ok_or(StakingError::MathOverflow)?;
        require!(
            ctx.accounts.reward_config.emitted_total == settled,
            StakingError::RewardVaultNotEmpty
        );
    }

    // 奖励金库与配置账户在同一笔交易中关闭，租金退给已验证的管理员。
    let pool_key = ctx.accounts.pool_state.key();
    let signer_seeds: &[&[&[u8]]] = &[&[
        VAULT_AUTHORITY_SEED,
        pool_key.as_ref(),
        &[ctx.accounts.pool_state.vault_authority_bump],
    ]];
    if surplus > 0 {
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
            surplus,
        )?;
        emit!(RewardSurplusRecoveredEvent {
            pool_state: pool_key,
            reward_config: ctx.accounts.reward_config.key(),
            reward_mint: ctx.accounts.reward_mint.key(),
            admin: ctx.accounts.admin.key(),
            destination: ctx.accounts.admin_reward_token_account.key(),
            amount: surplus,
        });
    }
    token::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program.to_account_info(),
        CloseAccount {
            account: ctx.accounts.reward_vault.to_account_info(),
            destination: ctx.accounts.admin.to_account_info(),
            authority: ctx.accounts.vault_authority.to_account_info(),
        },
        signer_seeds,
    ))?;

    let pool = &mut ctx.accounts.pool_state;
    pool.reward_count = pool
        .reward_count
        .checked_sub(1)
        .ok_or(StakingError::MathOverflow)?;

    emit!(RewardRemovedEvent {
        pool_state: pool.key(),
        reward_config: ctx.accounts.reward_config.key(),
        reward_mint: ctx.accounts.reward_mint.key(),
    });

    Ok(())
}

#[derive(Accounts)]
pub struct RemoveReward<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin @ StakingError::Unauthorized)]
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
        constraint = reward_vault.key() == reward_config.reward_vault @ StakingError::InvalidRewardVault,
        constraint = reward_vault.owner == vault_authority.key() @ StakingError::InvalidVaultAuthority,
        constraint = reward_vault.mint == reward_mint.key() @ StakingError::InvalidRewardMint
    )]
    pub reward_vault: Account<'info, TokenAccount>,
    #[account(
        mut,
        close = admin,
        seeds = [REWARD_CONFIG_SEED, pool_state.key().as_ref(), reward_mint.key().as_ref()],
        bump = reward_config.bump,
        constraint = reward_config.pool == pool_state.key() @ StakingError::InvalidRewardConfig
    )]
    pub reward_config: Account<'info, RewardConfig>,
    #[account(
        mut,
        constraint = admin_reward_token_account.mint == reward_mint.key() @ StakingError::InvalidRewardMint,
        constraint = admin_reward_token_account.owner == admin.key() @ StakingError::InvalidTokenOwner
    )]
    pub admin_reward_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
