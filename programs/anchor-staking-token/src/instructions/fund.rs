use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::errors::StakingError;
use crate::events::RewardVaultFundedEvent;
use crate::helpers::sync_named_rewards;
use crate::state::{PoolState, RewardConfig};
use crate::REWARD_CONFIG_SEED;

/// fund_reward_vault — 向指定奖励金库充值
///
/// 任何人都可以调用，不要求是管理员。
pub fn handler<'info>(
    ctx: Context<'_, '_, 'info, 'info, FundRewardVault<'info>>,
    amount: u64,
) -> Result<()> {
    require!(!ctx.accounts.pool_state.closing, StakingError::PoolClosing);
    require!(amount > 0, StakingError::InvalidAmount);
    let now = Clock::get()?.unix_timestamp;
    sync_named_rewards(
        &mut ctx.accounts.pool_state,
        &mut ctx.accounts.reward_config,
        ctx.remaining_accounts,
        now,
    )?;
    let accounted = (ctx.accounts.reward_config.free_budget as u128)
        .checked_add(ctx.accounts.reward_config.reserved_unclaimed as u128)
        .ok_or(StakingError::MathOverflow)?;
    require!(
        (ctx.accounts.reward_vault.amount as u128) >= accounted,
        StakingError::InsufficientRewardVaultBalance
    );
    let new_free = ctx
        .accounts
        .reward_config
        .free_budget
        .checked_add(amount)
        .ok_or(StakingError::MathOverflow)?;

    let cpi_accounts = Transfer {
        from: ctx.accounts.funder_reward_token_account.to_account_info(),
        to: ctx.accounts.reward_vault.to_account_info(),
        authority: ctx.accounts.funder.to_account_info(),
    };
    token::transfer(
        CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts),
        amount,
    )?;
    ctx.accounts.reward_config.free_budget = new_free;

    emit!(RewardVaultFundedEvent {
        pool_state: ctx.accounts.pool_state.key(),
        reward_config: ctx.accounts.reward_config.key(),
        funder: ctx.accounts.funder.key(),
        amount,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct FundRewardVault<'info> {
    #[account(mut)]
    pub funder: Signer<'info>,
    #[account(mut)]
    pub pool_state: Account<'info, PoolState>,
    #[account(
        mut,
        seeds = [REWARD_CONFIG_SEED, pool_state.key().as_ref(), reward_config.reward_mint.key().as_ref()],
        bump = reward_config.bump,
        constraint = reward_config.pool == pool_state.key() @ StakingError::InvalidRewardConfig
    )]
    pub reward_config: Account<'info, RewardConfig>,
    #[account(
        mut,
        constraint = funder_reward_token_account.mint == reward_config.reward_mint @ StakingError::InvalidRewardMint,
        constraint = funder_reward_token_account.owner == funder.key() @ StakingError::InvalidTokenOwner
    )]
    pub funder_reward_token_account: Account<'info, TokenAccount>,
    #[account(
        mut,
        constraint = reward_vault.key() == reward_config.reward_vault @ StakingError::InvalidRewardVault,
        constraint = reward_vault.mint == reward_config.reward_mint @ StakingError::InvalidRewardMint,
        constraint = reward_vault.owner == Pubkey::find_program_address(&[crate::VAULT_AUTHORITY_SEED, pool_state.key().as_ref()], &crate::ID).0 @ StakingError::InvalidVaultAuthority
    )]
    pub reward_vault: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}
