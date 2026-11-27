use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, Transfer};

use crate::errors::StakingError;
use crate::events::EmergencyWithdrawEvent;
use crate::helpers::{reclaim_index_dust, settle_user_reward, sync_paired_rewards};
use crate::state::{PoolState, RewardConfig, UserRewardEntry, UserStake};
use crate::{USER_STAKE_SEED, VAULT_AUTHORITY_SEED};

/// emergency_withdraw — 紧急取回全部质押本金
///
/// 放弃所有未领取的奖励，直接取回全部质押的 token。
/// 不受冷却期限制，池子暂停时仍可调用。
/// remaining_accounts 按 (RewardConfig, UserRewardEntry) 成对传入，用于清零 reward_debt。
pub fn handler<'info>(ctx: Context<'_, '_, 'info, 'info, EmergencyWithdraw<'info>>) -> Result<()> {
    require!(!ctx.accounts.pool_state.closing, StakingError::PoolClosing);
    let now = Clock::get()?.unix_timestamp;
    let mut configs =
        sync_paired_rewards(&mut ctx.accounts.pool_state, ctx.remaining_accounts, now)?;
    let user_stake = &ctx.accounts.user_stake;
    require!(user_stake.amount > 0, StakingError::InvalidAmount);

    let pool_key = ctx.accounts.pool_state.key();
    let user_key = ctx.accounts.user.key();
    let withdraw_amount = user_stake.amount;
    let reward_count = ctx.accounts.pool_state.reward_count as usize;
    let old_boosted = user_stake.boosted_shares;
    let new_pool_shares = ctx
        .accounts
        .pool_state
        .total_boosted_shares
        .checked_sub(old_boosted)
        .ok_or(StakingError::MathOverflow)?;

    // 结算所有奖励的 reward_debt（放弃 pending，清零 debt）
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

            // 清零 reward_debt 和 pending_reward（放弃所有奖励）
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

            let previously_pending = entry.pending_reward;
            settle_user_reward(old_boosted, &mut entry, config.acc_reward_per_share)?;
            let forfeited = entry.pending_reward;
            config.reserved_unclaimed = config
                .reserved_unclaimed
                .checked_sub(forfeited)
                .ok_or(StakingError::MathOverflow)?;
            config.settled_pending_total = config
                .settled_pending_total
                .checked_sub(previously_pending)
                .ok_or(StakingError::MathOverflow)?;
            config.free_budget = config
                .free_budget
                .checked_add(forfeited)
                .ok_or(StakingError::MathOverflow)?;
            config.forfeited_total = config
                .forfeited_total
                .checked_add(forfeited as u128)
                .ok_or(StakingError::MathOverflow)?;
            if new_pool_shares == 0 {
                reclaim_index_dust(config)?;
            }
            {
                let mut data = config_info.try_borrow_mut_data()?;
                config.try_serialize(&mut std::io::Cursor::new(&mut data[..]))?;
            }

            entry.pending_reward = 0;
            entry.reward_debt = 0;
            entry.reward_fraction = 0;

            let mut data = entry_info.try_borrow_mut_data()?;
            let mut cursor = std::io::Cursor::new(&mut data[..]);
            entry.try_serialize(&mut cursor)?;
        }
    }

    // CPI 转账：质押金库 → 用户钱包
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
        withdraw_amount,
    )?;

    // 重置用户状态（放弃所有奖励）
    let user_stake = &mut ctx.accounts.user_stake;
    user_stake.amount = 0;
    user_stake.last_stake_time = now;
    user_stake.initial_stake_time = now;
    user_stake.lock_duration = 0;
    user_stake.unlock_time = now;
    user_stake.boost_bps = 10_000;
    user_stake.boosted_shares = 0;

    let pool = &mut ctx.accounts.pool_state;
    pool.total_staked = pool
        .total_staked
        .checked_sub(withdraw_amount)
        .ok_or(StakingError::MathOverflow)?;
    pool.total_boosted_shares = new_pool_shares;

    emit!(EmergencyWithdrawEvent {
        pool_state: pool_key,
        user: user_key,
        amount: withdraw_amount,
        timestamp: now,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct EmergencyWithdraw<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(
        mut,
        constraint = pool_state.staking_vault == staking_vault.key() @ StakingError::InvalidStakingVault
    )]
    pub pool_state: Account<'info, PoolState>,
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
