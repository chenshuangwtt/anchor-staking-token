use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};

use crate::errors::StakingError;
use crate::events::StakeEvent;
use crate::helpers::{
    boost_bps_for_lock, compute_reward_debt, fixed_boosted_amount, next_unlock_time,
    settle_user_reward, sync_paired_rewards,
};
use crate::state::{PoolState, UserRewardEntry, UserStake};
use crate::{USER_STAKE_SEED, VAULT_AUTHORITY_SEED};

/// stake — 质押 token 到金库
///
/// 流程：结算所有奖励 → 初始化或更新 UserStake → CPI 转账 → 更新状态
/// remaining_accounts 按 (RewardConfig, UserRewardEntry) 成对传入。
/// UserRewardEntry 必须已初始化（通过 init_user_reward 指令或前端创建）。
pub fn handler<'info>(ctx: Context<'_, '_, 'info, 'info, Stake<'info>>, amount: u64) -> Result<()> {
    handler_with_lock(ctx, amount, 0)
}

pub fn handler_with_lock<'info>(
    ctx: Context<'_, '_, 'info, 'info, Stake<'info>>,
    amount: u64,
    lock_duration: i64,
) -> Result<()> {
    require!(!ctx.accounts.pool_state.closing, StakingError::PoolClosing);
    require!(!ctx.accounts.pool_state.paused, StakingError::PoolPaused);
    require!(
        !ctx.accounts.pool_state.rewards_exhausted,
        StakingError::RewardsExhausted
    );
    require!(amount > 0, StakingError::InvalidAmount);

    let now = Clock::get()?.unix_timestamp;
    let pool_key = ctx.accounts.pool_state.key();
    let user_key = ctx.accounts.user.key();
    let reward_count = ctx.accounts.pool_state.reward_count as usize;
    let mut configs =
        sync_paired_rewards(&mut ctx.accounts.pool_state, ctx.remaining_accounts, now)?;
    require!(
        !ctx.accounts.pool_state.rewards_exhausted,
        StakingError::RewardsExhausted
    );

    let requested_bps = boost_bps_for_lock(lock_duration)?;
    if ctx.accounts.user_stake.amount > 0 {
        require!(
            ctx.accounts.user_stake.lock_duration == lock_duration,
            StakingError::InvalidBoostConfig
        );
    }
    // 固定份额只在 stake/unstake 时变化，不随时间隐式变化。
    let user_amount = ctx.accounts.user_stake.amount;
    let old_boosted = ctx.accounts.user_stake.boosted_shares;
    let new_boosted = fixed_boosted_amount(
        user_amount
            .checked_add(amount)
            .ok_or(StakingError::MathOverflow)?,
        requested_bps,
    )?;

    // 处理 remaining_accounts（结算奖励）
    {
        let remaining = ctx.remaining_accounts;
        require!(
            remaining.len() == reward_count * 2,
            StakingError::InvalidRewardConfig
        );

        for i in 0..reward_count {
            let config_info = &remaining[i * 2];
            let entry_info = &remaining[i * 2 + 1];
            require!(
                config_info.is_writable && config_info.owner == &crate::ID,
                StakingError::InvalidRewardConfig
            );
            require!(
                entry_info.is_writable && entry_info.owner == &crate::ID,
                StakingError::InvalidUserRewardEntry
            );

            let config = &mut configs[i];

            // 检查 UserRewardEntry 是否已初始化
            let entry_data = entry_info.try_borrow_data()?;
            let is_initialized = entry_data.len() >= 8
                && entry_data[..8] != [0u8; 8]
                && entry_info.owner == &crate::ID;
            drop(entry_data);

            require!(is_initialized, StakingError::InvalidUserRewardEntry);

            // 已初始化：结算奖励（使用旧 boosted_amount）
            let mut entry =
                UserRewardEntry::try_deserialize(&mut &entry_info.try_borrow_data()?[..])?;
            require!(entry.user == user_key, StakingError::InvalidUserRewardEntry);
            require!(
                entry.reward_config == config_info.key(),
                StakingError::InvalidUserRewardEntry
            );
            require!(
                entry_info.key()
                    == Pubkey::find_program_address(
                        &[
                            crate::USER_REWARD_SEED,
                            user_key.as_ref(),
                            config_info.key().as_ref()
                        ],
                        &crate::ID
                    )
                    .0,
                StakingError::InvalidUserRewardEntry
            );

            if old_boosted > 0 {
                let new_rewards_u64 =
                    settle_user_reward(old_boosted, &mut entry, config.acc_reward_per_share)?;
                config.settled_pending_total = config
                    .settled_pending_total
                    .checked_add(new_rewards_u64)
                    .ok_or(StakingError::MathOverflow)?;
            }

            entry.reward_debt = compute_reward_debt(new_boosted, config.acc_reward_per_share)?;

            {
                let mut data = config_info.try_borrow_mut_data()?;
                config.try_serialize(&mut std::io::Cursor::new(&mut data[..]))?;
            }
            let mut data = entry_info.try_borrow_mut_data()?;
            let mut cursor = std::io::Cursor::new(&mut data[..]);
            entry.try_serialize(&mut cursor)?;
        }
    }

    // 初始化或验证 UserStake
    let user_stake = &mut ctx.accounts.user_stake;
    if user_stake.user == Pubkey::default() {
        ctx.accounts.pool_state.open_user_stakes = ctx
            .accounts
            .pool_state
            .open_user_stakes
            .checked_add(1)
            .ok_or(StakingError::MathOverflow)?;
        user_stake.user = user_key;
        user_stake.pool = pool_key;
        user_stake.amount = 0;
        user_stake.last_stake_time = now;
        user_stake.initial_stake_time = now;
        user_stake.bump = ctx.bumps.user_stake;
    } else {
        require_keys_eq!(user_stake.user, user_key, StakingError::InvalidUserStake);
        if user_amount == 0 {
            // 完整退出后的新一轮仓位应有自己的起始时间；锁仓仍由 last_stake_time/unlock_time 控制。
            user_stake.initial_stake_time = now;
        }
    }

    // CPI 转账：用户钱包 → 质押金库
    let cpi_accounts = Transfer {
        from: ctx.accounts.user_staking_token_account.to_account_info(),
        to: ctx.accounts.staking_vault.to_account_info(),
        authority: ctx.accounts.user.to_account_info(),
    };
    token::transfer(
        CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts),
        amount,
    )?;

    // old_boosted 已在前面计算，直接复用

    // 追加质押沿用原档位，并重新锁定整个仓位。
    user_stake.amount = user_stake
        .amount
        .checked_add(amount)
        .ok_or(StakingError::MathOverflow)?;
    user_stake.last_stake_time = now;
    user_stake.lock_duration = lock_duration;
    user_stake.boost_bps = requested_bps;
    user_stake.unlock_time = next_unlock_time(
        now,
        user_stake.unlock_time,
        lock_duration,
        ctx.accounts.pool_state.min_stake_duration,
    )?;
    let user_total_staked = user_stake.amount;

    // 新 boosted（使用保留的 duration）
    user_stake.boosted_shares = new_boosted;

    // 更新池子总质押量和 boosted shares
    let pool = &mut ctx.accounts.pool_state;
    pool.total_staked = pool
        .total_staked
        .checked_add(amount)
        .ok_or(StakingError::MathOverflow)?;
    pool.total_boosted_shares = pool
        .total_boosted_shares
        .checked_sub(old_boosted)
        .ok_or(StakingError::MathOverflow)?
        .checked_add(new_boosted)
        .ok_or(StakingError::MathOverflow)?;
    let pool_total_staked = pool.total_staked;

    emit!(StakeEvent {
        pool_state: pool_key,
        user: user_key,
        amount,
        user_total_staked,
        pool_total_staked,
        timestamp: now,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct Stake<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(
        mut,
        has_one = staking_mint @ StakingError::InvalidStakingMint,
        constraint = pool_state.staking_vault == staking_vault.key() @ StakingError::InvalidStakingVault
    )]
    pub pool_state: Account<'info, PoolState>,
    pub staking_mint: Account<'info, anchor_spl::token::Mint>,
    /// CHECK: PDA authority
    #[account(
        seeds = [VAULT_AUTHORITY_SEED, pool_state.key().as_ref()],
        bump = pool_state.vault_authority_bump
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        constraint = user_staking_token_account.mint == pool_state.staking_mint @ StakingError::InvalidStakingMint,
        constraint = user_staking_token_account.owner == user.key() @ StakingError::InvalidTokenOwner
    )]
    pub user_staking_token_account: Account<'info, anchor_spl::token::TokenAccount>,
    #[account(
        mut,
        constraint = staking_vault.key() == pool_state.staking_vault @ StakingError::InvalidStakingVault,
        constraint = staking_vault.mint == pool_state.staking_mint @ StakingError::InvalidStakingMint,
        constraint = staking_vault.owner == vault_authority.key() @ StakingError::InvalidVaultAuthority
    )]
    pub staking_vault: Account<'info, anchor_spl::token::TokenAccount>,
    #[account(
        init_if_needed,
        payer = user,
        space = 8 + UserStake::LEN,
        seeds = [USER_STAKE_SEED, pool_state.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub user_stake: Account<'info, UserStake>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}
