use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};

use crate::errors::StakingError;
use crate::events::UnstakeEvent;
use crate::helpers::{
    compute_reward_debt, fixed_boosted_amount, reclaim_index_dust, settle_user_reward,
    sync_paired_rewards,
};
use crate::state::{PoolState, UserRewardEntry, UserStake};
use crate::{USER_STAKE_SEED, VAULT_AUTHORITY_SEED};

/// unstake — 从金库赎回质押的 token
///
/// 流程：检查冷却期 → 结算所有奖励 → CPI 转账 → 更新状态
pub fn handler<'info>(
    ctx: Context<'_, '_, 'info, 'info, Unstake<'info>>,
    amount: u64,
) -> Result<()> {
    require!(amount > 0, StakingError::InvalidAmount);
    require!(
        ctx.accounts.user_stake.amount >= amount,
        StakingError::UnstakeAmountExceedsBalance
    );

    let now = Clock::get()?.unix_timestamp;
    let mut configs =
        sync_paired_rewards(&mut ctx.accounts.pool_state, ctx.remaining_accounts, now)?;
    if !ctx.accounts.pool_state.closing
        && !ctx.accounts.pool_state.paused
        && !ctx.accounts.pool_state.rewards_exhausted
    {
        let user_stake = &ctx.accounts.user_stake;
        let elapsed = now.checked_sub(user_stake.last_stake_time).unwrap_or(0);
        require!(
            elapsed >= ctx.accounts.pool_state.min_stake_duration,
            StakingError::CooldownNotMet
        );
        require!(now >= user_stake.unlock_time, StakingError::CooldownNotMet);
    }

    let pool_key = ctx.accounts.pool_state.key();
    let user_key = ctx.accounts.user.key();
    let reward_count = ctx.accounts.pool_state.reward_count as usize;
    let user_amount = ctx.accounts.user_stake.amount;
    let new_user_amount = user_amount
        .checked_sub(amount)
        .ok_or(StakingError::MathOverflow)?;

    // 计算旧 boost（用于 settle 和 total_boosted_shares 更新）
    let old_boosted = ctx.accounts.user_stake.boosted_shares;
    let boost_bps = ctx.accounts.user_stake.boost_bps;
    let new_boosted = fixed_boosted_amount(new_user_amount, boost_bps)?;
    let new_pool_shares = ctx
        .accounts
        .pool_state
        .total_boosted_shares
        .checked_sub(old_boosted)
        .ok_or(StakingError::MathOverflow)?
        .checked_add(new_boosted)
        .ok_or(StakingError::MathOverflow)?;

    // 先处理 remaining_accounts（结算奖励）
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
            if new_user_amount == 0 {
                // 完全退出时放弃不可单独领取的亚最小单位余量。
                entry.reward_fraction = 0;
            }
            if new_pool_shares == 0 {
                reclaim_index_dust(config)?;
            }

            {
                let mut data = config_info.try_borrow_mut_data()?;
                config.try_serialize(&mut std::io::Cursor::new(&mut data[..]))?;
            }
            let mut data = entry_info.try_borrow_mut_data()?;
            let mut cursor = std::io::Cursor::new(&mut data[..]);
            entry.try_serialize(&mut cursor)?;
        }
    }

    // CPI 转账：质押金库 → 用户钱包（PDA 签名）
    let signer_seeds: &[&[&[u8]]] = &[&[
        VAULT_AUTHORITY_SEED,
        pool_key.as_ref(),
        &[ctx.accounts.pool_state.vault_authority_bump],
    ]];
    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.staking_vault.to_account_info(),
                to: ctx.accounts.user_staking_token_account.to_account_info(),
                authority: ctx.accounts.vault_authority.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
    )?;

    // old_boosted 已在前面计算，直接复用

    // 更新用户状态
    let user_stake = &mut ctx.accounts.user_stake;
    user_stake.amount = new_user_amount;
    user_stake.last_stake_time = now;
    // 部分退出保留固定倍率，完全退出才清空档位。
    if new_user_amount == 0 {
        user_stake.initial_stake_time = now;
        user_stake.unlock_time = now;
        user_stake.lock_duration = 0;
        user_stake.boost_bps = 10_000;
    }
    let user_remaining_staked = user_stake.amount;

    // 新有效份额按原锁仓档位计算。
    user_stake.boosted_shares = new_boosted;

    // 更新池子总质押量和 boosted shares
    let pool = &mut ctx.accounts.pool_state;
    pool.total_staked = pool
        .total_staked
        .checked_sub(amount)
        .ok_or(StakingError::MathOverflow)?;
    pool.total_boosted_shares = new_pool_shares;
    let pool_total_staked = pool.total_staked;

    emit!(UnstakeEvent {
        pool_state: pool_key,
        user: user_key,
        amount,
        user_remaining_staked,
        pool_total_staked,
        timestamp: now,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct Unstake<'info> {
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
        seeds = [USER_STAKE_SEED, pool_state.key().as_ref(), user.key().as_ref()],
        bump = user_stake.bump,
        constraint = user_stake.user == user.key() @ StakingError::InvalidUserStake
    )]
    pub user_stake: Account<'info, UserStake>,
    #[account(
        mut,
        constraint = staking_vault.key() == pool_state.staking_vault @ StakingError::InvalidStakingVault,
        constraint = staking_vault.mint == pool_state.staking_mint @ StakingError::InvalidStakingMint,
        constraint = staking_vault.owner == vault_authority.key() @ StakingError::InvalidVaultAuthority
    )]
    pub staking_vault: Account<'info, anchor_spl::token::TokenAccount>,
    #[account(
        mut,
        constraint = user_staking_token_account.mint == pool_state.staking_mint @ StakingError::InvalidStakingMint,
        constraint = user_staking_token_account.owner == user.key() @ StakingError::InvalidTokenOwner
    )]
    pub user_staking_token_account: Account<'info, anchor_spl::token::TokenAccount>,
    pub token_program: Program<'info, Token>,
}
