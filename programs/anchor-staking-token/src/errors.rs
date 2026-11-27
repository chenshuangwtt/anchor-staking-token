use anchor_lang::prelude::*;

#[error_code]
pub enum StakingError {
    #[msg("The staking pool is paused")]
    PoolPaused,
    #[msg("Amount must be greater than zero")]
    InvalidAmount,
    #[msg("Integer overflow or underflow")]
    MathOverflow,
    #[msg("Current timestamp is earlier than the previous update timestamp")]
    InvalidTimestamp,
    #[msg("Reward vault balance is insufficient")]
    InsufficientRewardVaultBalance,
    #[msg("No rewards are available to claim")]
    NoRewardsToClaim,
    #[msg("Unstake amount exceeds the user's staked balance")]
    UnstakeAmountExceedsBalance,
    #[msg("Caller is not authorized")]
    Unauthorized,
    #[msg("Invalid staking mint")]
    InvalidStakingMint,
    #[msg("Invalid reward mint")]
    InvalidRewardMint,
    #[msg("Invalid token account owner")]
    InvalidTokenOwner,
    #[msg("Invalid staking vault")]
    InvalidStakingVault,
    #[msg("Invalid reward vault")]
    InvalidRewardVault,
    #[msg("Invalid vault authority")]
    InvalidVaultAuthority,
    #[msg("Invalid user stake account")]
    InvalidUserStake,
    #[msg("Minimum stake duration has not been met")]
    CooldownNotMet,
    #[msg("Pool cannot be closed: remaining staked tokens or vault balances")]
    PoolNotClosed,
    #[msg("Reward config does not belong to this pool")]
    InvalidRewardConfig,
    #[msg("Reward mint already added to this pool")]
    DuplicateRewardMint,
    #[msg("Maximum number of reward tokens reached")]
    MaxRewardsReached,
    #[msg("Reward vault still has balance, withdraw before removing")]
    RewardVaultNotEmpty,
    #[msg("Invalid user reward entry")]
    InvalidUserRewardEntry,
    #[msg("Invalid boost configuration: max_boost_bps must be >= 10000")]
    InvalidBoostConfig,
    #[msg("Invalid admin address: cannot be the zero address")]
    InvalidAdmin,
    #[msg("Reward emission is exhausted; administrator must fund and resume")]
    RewardsExhausted,
    #[msg("Pool is already paused")]
    AlreadyPaused,
    #[msg("Pool is already active")]
    AlreadyActive,
    #[msg("Enabled reward config has no free budget")]
    InsufficientRewardBudget,
    #[msg("Pool is permanently closing")]
    PoolClosing,
    #[msg("Pool has already entered closing")]
    AlreadyClosing,
    #[msg("User accounts remain open; finalize is not allowed")]
    OutstandingUserAccounts,
    #[msg("User position or reward entry is not fully settled")]
    UnsettledUserAccount,
}
