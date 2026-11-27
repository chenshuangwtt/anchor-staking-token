use anchor_lang::prelude::*;

use crate::errors::StakingError;
use crate::events::UserRewardEntryCreatedEvent;
use crate::state::{RewardConfig, UserRewardEntry, UserStake};
use crate::{REWARD_CONFIG_SEED, USER_REWARD_SEED, USER_STAKE_SEED};

/// init_user_reward — 初始化用户的 RewardEntry 账户
///
/// 前端在用户首次质押或领取前调用，为每个 RewardConfig 创建对应的 UserRewardEntry。
/// 使用 init_if_needed，已存在时跳过。
/// Closing 时须在 remaining_accounts 中额外传入本人的只读 UserStake PDA。
pub fn handler(ctx: Context<InitUserReward>) -> Result<()> {
    if ctx.accounts.pool_state.closing {
        // 清算期只能为本人已有的非零仓位补建条目。新增奖励配置的索引从 0 开始；
        // 缺少该条目时，stake/unstake 均不能改变份额，因此零债务保留了完整权益。
        require!(
            ctx.remaining_accounts.len() == 1,
            StakingError::InvalidUserStake
        );
        let stake_info = &ctx.remaining_accounts[0];
        let expected = Pubkey::find_program_address(
            &[
                USER_STAKE_SEED,
                ctx.accounts.pool_state.key().as_ref(),
                ctx.accounts.user.key().as_ref(),
            ],
            &crate::ID,
        )
        .0;
        require_keys_eq!(stake_info.key(), expected, StakingError::InvalidUserStake);
        require_keys_eq!(*stake_info.owner, crate::ID, StakingError::InvalidUserStake);
        let stake = UserStake::try_deserialize(&mut &stake_info.try_borrow_data()?[..])?;
        require!(
            stake.user == ctx.accounts.user.key()
                && stake.pool == ctx.accounts.pool_state.key()
                && stake.amount > 0
                && stake.boosted_shares > 0,
            StakingError::InvalidUserStake
        );
    }
    let entry = &mut ctx.accounts.user_reward_entry;
    if entry.user == Pubkey::default() {
        ctx.accounts.pool_state.open_reward_entries = ctx
            .accounts
            .pool_state
            .open_reward_entries
            .checked_add(1)
            .ok_or(StakingError::MathOverflow)?;
        entry.user = ctx.accounts.user.key();
        entry.reward_config = ctx.accounts.reward_config.key();
        entry.reward_debt = 0;
        entry.reward_fraction = 0;
        entry.pending_reward = 0;
        entry.bump = ctx.bumps.user_reward_entry;

        emit!(UserRewardEntryCreatedEvent {
            user: ctx.accounts.user.key(),
            reward_config: ctx.accounts.reward_config.key(),
            user_reward_entry: ctx.accounts.user_reward_entry.key(),
        });
    }
    Ok(())
}

#[derive(Accounts)]
pub struct InitUserReward<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut)]
    pub pool_state: Account<'info, crate::state::PoolState>,
    #[account(
        seeds = [REWARD_CONFIG_SEED, pool_state.key().as_ref(), reward_config.reward_mint.key().as_ref()],
        bump = reward_config.bump,
        constraint = reward_config.pool == pool_state.key() @ StakingError::InvalidRewardConfig
    )]
    pub reward_config: Account<'info, RewardConfig>,
    #[account(
        init_if_needed,
        payer = user,
        space = 8 + UserRewardEntry::LEN,
        seeds = [USER_REWARD_SEED, user.key().as_ref(), reward_config.key().as_ref()],
        bump
    )]
    pub user_reward_entry: Account<'info, UserRewardEntry>,
    pub system_program: Program<'info, System>,
}
