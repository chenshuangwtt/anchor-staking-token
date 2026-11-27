use anchor_lang::prelude::*;

use crate::errors::StakingError;
use crate::state::{PoolState, RewardConfig, UserRewardEntry};

/// 放大因子：acc_reward_per_share 使用 u128 存储，放大 1e12 倍以保留精度
pub const SCALE: u128 = 1_000_000_000_000;

/// accrue_pool_reward — 结算单个 RewardConfig 的池子级别奖励累积
///
/// 核心算法：acc_reward_per_share += (reward_rate_per_second * elapsed * SCALE) / total_boosted_shares
/// 只在 total_boosted_shares > 0 时累积，避免空池期奖励被浪费。
pub fn accrue_pool_reward(pool: &PoolState, config: &mut RewardConfig, now: i64) -> Result<()> {
    if pool.total_boosted_shares == 0 || config.last_reward_time == 0 {
        config.last_reward_time = now;
        return Ok(());
    }

    require!(
        now >= config.last_reward_time,
        StakingError::InvalidTimestamp
    );

    let elapsed = now
        .checked_sub(config.last_reward_time)
        .ok_or(StakingError::InvalidTimestamp)?;
    if elapsed == 0 {
        return Ok(());
    }

    let elapsed_u64 = u64::try_from(elapsed).map_err(|_| StakingError::InvalidTimestamp)?;

    let theoretical = (config.reward_rate_per_second as u128)
        .checked_mul(elapsed_u64 as u128)
        .ok_or(StakingError::MathOverflow)?;
    let reward = theoretical.min(config.free_budget as u128);

    let increment = reward
        .checked_mul(SCALE)
        .ok_or(StakingError::MathOverflow)?
        .checked_div(pool.total_boosted_shares as u128)
        .ok_or(StakingError::MathOverflow)?;

    config.acc_reward_per_share = config
        .acc_reward_per_share
        .checked_add(increment)
        .ok_or(StakingError::MathOverflow)?;
    let committed = u64::try_from(reward).map_err(|_| StakingError::MathOverflow)?;
    config.free_budget = config
        .free_budget
        .checked_sub(committed)
        .ok_or(StakingError::MathOverflow)?;
    config.reserved_unclaimed = config
        .reserved_unclaimed
        .checked_add(committed)
        .ok_or(StakingError::MathOverflow)?;
    config.emitted_total = config
        .emitted_total
        .checked_add(reward)
        .ok_or(StakingError::MathOverflow)?;
    // 无预算区间也推进时间；后续充值不会追溯补发。
    config.last_reward_time = now;

    Ok(())
}

/// 把所有奖励配置结算到同一个最早耗尽时刻。调用方必须先验证并传入完整配置集。
pub fn sync_pool_rewards(
    pool: &mut PoolState,
    configs: &mut [RewardConfig],
    now: i64,
) -> Result<()> {
    require!(
        configs.len() == pool.reward_count as usize,
        StakingError::InvalidRewardConfig
    );
    for config in configs.iter() {
        require!(
            now >= config.last_reward_time,
            StakingError::InvalidTimestamp
        );
    }
    if pool.closing || pool.paused || pool.rewards_exhausted {
        return Ok(());
    }

    if configs
        .iter()
        .any(|c| c.reward_rate_per_second > 0 && c.free_budget == 0)
    {
        pool.rewards_exhausted = true;
        pool.exhausted_at = configs
            .iter()
            .filter(|c| c.reward_rate_per_second > 0 && c.free_budget == 0)
            .map(|c| c.last_reward_time)
            .min()
            .unwrap_or(now);
        return Ok(());
    }

    if pool.total_boosted_shares == 0 {
        for config in configs.iter_mut() {
            config.last_reward_time = now;
        }
        return Ok(());
    }

    let mut boundary = now;
    for config in configs.iter().filter(|c| c.reward_rate_per_second > 0) {
        let elapsed = now
            .checked_sub(config.last_reward_time)
            .ok_or(StakingError::InvalidTimestamp)? as u64;
        let seconds = config.free_budget / config.reward_rate_per_second
            + u64::from(config.free_budget % config.reward_rate_per_second != 0);
        if seconds <= elapsed {
            let end = config
                .last_reward_time
                .checked_add(i64::try_from(seconds).map_err(|_| StakingError::InvalidTimestamp)?)
                .ok_or(StakingError::InvalidTimestamp)?;
            boundary = boundary.min(end);
        }
    }

    // 先用原池份额统一结算，之后用户操作才能改变份额。
    for config in configs.iter_mut() {
        accrue_pool_reward(pool, config, boundary)?;
    }
    if configs
        .iter()
        .any(|c| c.reward_rate_per_second > 0 && c.free_budget == 0)
    {
        pool.rewards_exhausted = true;
        pool.exhausted_at = boundary;
    }
    Ok(())
}

/// 检查账户数量、归属、PDA 和唯一性；不能让调用者省略预算较少的奖励配置。
pub fn load_reward_configs<'info>(
    pool_key: Pubkey,
    reward_count: u8,
    infos: &[AccountInfo<'info>],
) -> Result<Vec<RewardConfig>> {
    require!(
        infos.len() == reward_count as usize,
        StakingError::InvalidRewardConfig
    );
    let mut configs = Vec::with_capacity(infos.len());
    for (index, info) in infos.iter().enumerate() {
        require!(
            info.is_writable && info.owner == &crate::ID,
            StakingError::InvalidRewardConfig
        );
        require!(
            !infos[..index]
                .iter()
                .any(|previous| previous.key() == info.key()),
            StakingError::InvalidRewardConfig
        );
        let data = info.try_borrow_data()?;
        require!(
            data.len() >= 8 + RewardConfig::LEN,
            StakingError::InvalidRewardConfig
        );
        let config = RewardConfig::try_deserialize(&mut &data[..])?;
        require!(config.pool == pool_key, StakingError::InvalidRewardConfig);
        let expected = Pubkey::find_program_address(
            &[
                crate::REWARD_CONFIG_SEED,
                pool_key.as_ref(),
                config.reward_mint.as_ref(),
            ],
            &crate::ID,
        )
        .0;
        require!(info.key() == expected, StakingError::InvalidRewardConfig);
        configs.push(config);
    }
    Ok(configs)
}

pub fn save_reward_configs<'info>(
    infos: &[AccountInfo<'info>],
    configs: &[RewardConfig],
) -> Result<()> {
    require!(
        infos.len() == configs.len(),
        StakingError::InvalidRewardConfig
    );
    for (info, config) in infos.iter().zip(configs) {
        let mut data = info.try_borrow_mut_data()?;
        config.try_serialize(&mut std::io::Cursor::new(&mut data[..]))?;
    }
    Ok(())
}

/// 指令已声明一个 RewardConfig 时，其余配置必须作为 remaining_accounts 提交。
pub fn sync_named_rewards<'info>(
    pool: &mut Account<'info, PoolState>,
    target: &mut Account<'info, RewardConfig>,
    others: &[AccountInfo<'info>],
    now: i64,
) -> Result<()> {
    let mut infos = Vec::with_capacity(others.len() + 1);
    infos.push(target.to_account_info());
    infos.extend_from_slice(others);
    let mut configs = load_reward_configs(pool.key(), pool.reward_count, &infos)?;
    let was_exhausted = pool.rewards_exhausted;
    sync_pool_rewards(pool, &mut configs, now)?;
    if !was_exhausted && pool.rewards_exhausted {
        emit!(crate::events::RewardsExhaustedEvent {
            pool_state: pool.key(),
            exhausted_at: pool.exhausted_at,
        });
    }
    save_reward_configs(&infos[1..], &configs[1..])?;
    **target = configs.remove(0);
    Ok(())
}

pub fn sync_remaining_rewards<'info>(
    pool: &mut Account<'info, PoolState>,
    infos: &[AccountInfo<'info>],
    now: i64,
) -> Result<()> {
    let mut configs = load_reward_configs(pool.key(), pool.reward_count, infos)?;
    let was_exhausted = pool.rewards_exhausted;
    sync_pool_rewards(pool, &mut configs, now)?;
    if !was_exhausted && pool.rewards_exhausted {
        emit!(crate::events::RewardsExhaustedEvent {
            pool_state: pool.key(),
            exhausted_at: pool.exhausted_at,
        });
    }
    save_reward_configs(infos, &configs)
}

/// 用户指令的剩余账户按 (RewardConfig, UserRewardEntry) 排列。
pub fn sync_paired_rewards<'info>(
    pool: &mut Account<'info, PoolState>,
    remaining: &[AccountInfo<'info>],
    now: i64,
) -> Result<Vec<RewardConfig>> {
    require!(
        remaining.len() == pool.reward_count as usize * 2,
        StakingError::InvalidRewardConfig
    );
    let infos: Vec<AccountInfo<'info>> = remaining.iter().step_by(2).cloned().collect();
    let mut configs = load_reward_configs(pool.key(), pool.reward_count, &infos)?;
    let was_exhausted = pool.rewards_exhausted;
    sync_pool_rewards(pool, &mut configs, now)?;
    if !was_exhausted && pool.rewards_exhausted {
        emit!(crate::events::RewardsExhaustedEvent {
            pool_state: pool.key(),
            exhausted_at: pool.exhausted_at,
        });
    }
    Ok(configs)
}

pub fn resume_rewards<'info>(
    pool: &mut Account<'info, PoolState>,
    infos: &[AccountInfo<'info>],
    now: i64,
) -> Result<()> {
    let mut configs = load_reward_configs(pool.key(), pool.reward_count, infos)?;
    resume_pool_rewards(pool, &mut configs, now)?;
    save_reward_configs(infos, &configs)
}

pub fn resume_pool_rewards(
    pool: &mut PoolState,
    configs: &mut [RewardConfig],
    now: i64,
) -> Result<()> {
    require!(!pool.closing, StakingError::PoolClosing);
    require!(
        configs.len() == pool.reward_count as usize,
        StakingError::InvalidRewardConfig
    );
    require!(
        pool.paused || pool.rewards_exhausted,
        StakingError::AlreadyActive
    );
    require!(
        configs
            .iter()
            .all(|c| c.reward_rate_per_second == 0 || c.free_budget > 0),
        StakingError::InsufficientRewardBudget
    );
    for config in configs.iter_mut() {
        require!(
            now >= config.last_reward_time,
            StakingError::InvalidTimestamp
        );
        config.last_reward_time = now;
    }
    pool.paused = false;
    pool.rewards_exhausted = false;
    pool.exhausted_at = 0;
    Ok(())
}

pub fn mark_exhausted_if_unfunded(pool: &mut Account<PoolState>, config: &RewardConfig, now: i64) {
    if !pool.closing
        && config.reward_rate_per_second > 0
        && config.free_budget == 0
        && !pool.rewards_exhausted
    {
        pool.rewards_exhausted = true;
        pool.exhausted_at = now;
        emit!(crate::events::RewardsExhaustedEvent {
            pool_state: pool.key(),
            exhausted_at: now,
        });
    }
}

pub fn boost_bps_for_lock(seconds: i64) -> Result<u32> {
    match seconds {
        0 => Ok(10_000),
        2_592_000 => Ok(12_000),
        7_776_000 => Ok(15_000),
        15_552_000 => Ok(20_000),
        _ => err!(StakingError::InvalidBoostConfig),
    }
}

pub fn fixed_boosted_amount(amount: u64, bps: u32) -> Result<u64> {
    let shares = (amount as u128)
        .checked_mul(bps as u128)
        .ok_or(StakingError::MathOverflow)?
        .checked_div(10_000)
        .ok_or(StakingError::MathOverflow)?;
    u64::try_from(shares).map_err(|_| StakingError::MathOverflow.into())
}

pub fn next_unlock_time(now: i64, previous: i64, tier: i64, pool_minimum: i64) -> Result<i64> {
    Ok(previous.max(
        now.checked_add(tier.max(pool_minimum))
            .ok_or(StakingError::InvalidTimestamp)?,
    ))
}

/// 所有有效份额退出后，Reserved 中超过实际 Pending 的部分无法再被领取。
pub fn reclaim_index_dust(config: &mut RewardConfig) -> Result<()> {
    let dust = config
        .reserved_unclaimed
        .checked_sub(config.settled_pending_total)
        .ok_or(StakingError::MathOverflow)?;
    config.reserved_unclaimed = config.settled_pending_total;
    config.free_budget = config
        .free_budget
        .checked_add(dust)
        .ok_or(StakingError::MathOverflow)?;
    config.dust_reclaimed_total = config
        .dust_reclaimed_total
        .checked_add(dust as u128)
        .ok_or(StakingError::MathOverflow)?;
    Ok(())
}

/// settle_user_reward — 结算用户在某个 RewardConfig 上的待领取奖励
///
/// 债务与指数同样保持 SCALE 精度，余数留在用户条目，防止变更份额时反复取整超额分配。
/// numerator = boosted_amount * index - reward_debt + reward_fraction。
/// 本次整数奖励为 numerator / SCALE，余数继续结转。
///
/// 注意：调用方需传入仓位记录的固定 boosted_shares，而非原始 user_amount。
pub fn settle_user_reward(
    boosted_amount: u64,
    entry: &mut UserRewardEntry,
    acc_reward_per_share: u128,
) -> Result<u64> {
    if boosted_amount == 0 {
        return Ok(0);
    }

    let accumulated = (boosted_amount as u128)
        .checked_mul(acc_reward_per_share)
        .ok_or(StakingError::MathOverflow)?;
    let new_numerator = accumulated
        .checked_sub(entry.reward_debt)
        .ok_or(StakingError::MathOverflow)?
        .checked_add(entry.reward_fraction as u128)
        .ok_or(StakingError::MathOverflow)?;
    let new_rewards_u64 =
        u64::try_from(new_numerator / SCALE).map_err(|_| StakingError::MathOverflow)?;
    entry.reward_fraction =
        u64::try_from(new_numerator % SCALE).map_err(|_| StakingError::MathOverflow)?;
    entry.pending_reward = entry
        .pending_reward
        .checked_add(new_rewards_u64)
        .ok_or(StakingError::MathOverflow)?;
    entry.reward_debt = accumulated;

    Ok(new_rewards_u64)
}

/// compute_accumulated_reward — 计算累计奖励（u128）
///
/// 公式：amount * acc_reward_per_share / SCALE
pub fn compute_accumulated_reward(amount: u64, acc_reward_per_share: u128) -> Result<u128> {
    let result = (amount as u128)
        .checked_mul(acc_reward_per_share)
        .ok_or(StakingError::MathOverflow)?
        .checked_div(SCALE)
        .ok_or(StakingError::MathOverflow)?;
    Ok(result)
}

/// compute_reward_debt — 计算奖励债务快照
///
/// 不除以 SCALE；这是与累计索引同精度的精确债务分子。
pub fn compute_reward_debt(amount: u64, acc_reward_per_share: u128) -> Result<u128> {
    (amount as u128)
        .checked_mul(acc_reward_per_share)
        .ok_or(StakingError::MathOverflow.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pool(shares: u64) -> PoolState {
        PoolState {
            admin: Pubkey::default(),
            staking_mint: Pubkey::default(),
            staking_vault: Pubkey::default(),
            vault_authority_bump: 0,
            total_staked: shares,
            paused: false,
            rewards_exhausted: false,
            exhausted_at: 0,
            min_stake_duration: 0,
            pending_admin: Pubkey::default(),
            reward_count: 1,
            max_boost_bps: 10_000,
            boost_max_period: 0,
            total_boosted_shares: shares,
            closing: false,
            open_user_stakes: 0,
            open_reward_entries: 0,
        }
    }

    fn config(rate: u64, free: u64) -> RewardConfig {
        RewardConfig {
            pool: Pubkey::default(),
            reward_mint: Pubkey::default(),
            reward_vault: Pubkey::default(),
            reward_rate_per_second: rate,
            acc_reward_per_share: 0,
            last_reward_time: 1,
            free_budget: free,
            reserved_unclaimed: 0,
            settled_pending_total: 0,
            emitted_total: 0,
            paid_total: 0,
            forfeited_total: 0,
            dust_reclaimed_total: 0,
            bump: 0,
        }
    }

    #[test]
    fn fixed_boost_tiers_and_boundaries() {
        for (duration, bps) in [
            (0, 10_000),
            (2_592_000, 12_000),
            (7_776_000, 15_000),
            (15_552_000, 20_000),
        ] {
            assert_eq!(boost_bps_for_lock(duration).unwrap(), bps);
            assert_eq!(fixed_boosted_amount(100, bps).unwrap(), bps as u64 / 100);
        }
        assert!(boost_bps_for_lock(1).is_err());
        assert_eq!(fixed_boosted_amount(1, 12_000).unwrap(), 1);
        assert!(fixed_boosted_amount(u64::MAX, 20_000).is_err());
    }

    #[test]
    fn budget_is_reserved_once_and_never_backfilled() {
        let mut c = config(30, 100);
        accrue_pool_reward(&pool(300), &mut c, 4).unwrap();
        assert_eq!(
            (c.free_budget, c.reserved_unclaimed, c.emitted_total),
            (10, 90, 90)
        );
        assert_eq!(
            compute_accumulated_reward(100, c.acc_reward_per_share).unwrap(),
            30
        );
        assert_eq!(
            compute_accumulated_reward(200, c.acc_reward_per_share).unwrap(),
            60
        );
        accrue_pool_reward(&pool(300), &mut c, 5).unwrap();
        assert_eq!(
            (c.free_budget, c.reserved_unclaimed, c.emitted_total),
            (0, 100, 100)
        );
        accrue_pool_reward(&pool(300), &mut c, 100).unwrap();
        assert_eq!(c.emitted_total, 100);
        c.free_budget = 20;
        accrue_pool_reward(&pool(300), &mut c, 101).unwrap();
        assert_eq!(c.emitted_total, 120);
        assert_eq!(c.reserved_unclaimed, 120);
    }

    #[test]
    fn zero_rate_empty_pool_and_dust() {
        let mut c = config(0, 10);
        accrue_pool_reward(&pool(1), &mut c, 10).unwrap();
        assert_eq!((c.free_budget, c.reserved_unclaimed), (10, 0));
        c.reward_rate_per_second = 1;
        accrue_pool_reward(&pool(0), &mut c, 20).unwrap();
        assert_eq!(c.free_budget, 10);
        accrue_pool_reward(&pool(2), &mut c, 21).unwrap();
        assert_eq!((c.free_budget, c.reserved_unclaimed), (9, 1));
        assert_eq!(
            compute_accumulated_reward(1, c.acc_reward_per_share).unwrap(),
            0
        );
    }

    #[test]
    fn final_exit_reclaims_only_unclaimable_index_dust() {
        let mut c = config(1, 10);
        accrue_pool_reward(&pool(2), &mut c, 2).unwrap();
        assert_eq!(c.reserved_unclaimed, 1);
        assert_eq!(
            compute_accumulated_reward(1, c.acc_reward_per_share).unwrap(),
            0
        );
        reclaim_index_dust(&mut c).unwrap();
        assert_eq!(
            (c.free_budget, c.reserved_unclaimed, c.dust_reclaimed_total),
            (10, 0, 1)
        );

        c.reserved_unclaimed = 9;
        c.settled_pending_total = 7;
        reclaim_index_dust(&mut c).unwrap();
        assert_eq!(
            (c.free_budget, c.reserved_unclaimed, c.settled_pending_total),
            (12, 7, 7)
        );
        assert!(c.reserved_unclaimed >= c.settled_pending_total);
    }

    #[test]
    fn repeated_share_changes_cannot_overallocate_reserved_rewards() {
        let mut c = config(0, 1_000_000);
        let mut shares = [0u64; 3];
        let mut entries = std::array::from_fn::<UserRewardEntry, 3, _>(|_| UserRewardEntry {
            user: Pubkey::default(),
            reward_config: Pubkey::default(),
            reward_debt: 0,
            reward_fraction: 0,
            pending_reward: 0,
            bump: 0,
        });
        let mut seed = 13u64;
        let mut next = || {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            seed
        };

        for _ in 0..2_000 {
            let user = (next() % 3) as usize;
            let action = next() % 4;
            let total: u64 = shares.iter().sum();
            if action == 0 && total > 0 {
                let reward = next() % 4;
                c.acc_reward_per_share += reward as u128 * SCALE / total as u128;
                c.free_budget -= reward;
                c.reserved_unclaimed += reward;
                c.emitted_total += reward as u128;
            } else {
                let earned =
                    settle_user_reward(shares[user], &mut entries[user], c.acc_reward_per_share)
                        .unwrap();
                c.settled_pending_total += earned;
                if action == 1 {
                    shares[user] = next() % 5;
                    entries[user].reward_debt =
                        compute_reward_debt(shares[user], c.acc_reward_per_share).unwrap();
                    if shares[user] == 0 {
                        entries[user].reward_fraction = 0;
                    }
                    if shares.iter().all(|share| *share == 0) {
                        reclaim_index_dust(&mut c).unwrap();
                    }
                } else if action == 2 {
                    let amount = entries[user].pending_reward;
                    c.reserved_unclaimed -= amount;
                    c.settled_pending_total -= amount;
                    c.paid_total += amount as u128;
                    entries[user].pending_reward = 0;
                }
            }
            assert!(c.reserved_unclaimed >= c.settled_pending_total);
            assert_eq!(
                c.settled_pending_total,
                entries
                    .iter()
                    .map(|entry| entry.pending_reward)
                    .sum::<u64>()
            );
            assert_eq!(
                c.emitted_total,
                c.paid_total + c.reserved_unclaimed as u128 + c.dust_reclaimed_total
            );
        }
    }

    #[test]
    fn two_fixed_tiers_split_emission_by_shares() {
        let a = fixed_boosted_amount(100_000_000, 10_000).unwrap();
        let b = fixed_boosted_amount(100_000_000, 20_000).unwrap();
        let mut c = config(300, 300);
        accrue_pool_reward(&pool(a + b), &mut c, 2).unwrap();
        assert_eq!(
            compute_accumulated_reward(a, c.acc_reward_per_share).unwrap(),
            100
        );
        assert_eq!(
            compute_accumulated_reward(b, c.acc_reward_per_share).unwrap(),
            200
        );
        assert_eq!(
            (c.free_budget, c.reserved_unclaimed, c.emitted_total),
            (0, 300, 300)
        );
    }

    #[test]
    fn separate_reward_configs_never_share_a_budget() {
        let mut first = config(100, 10);
        let mut second = config(100, 50);
        accrue_pool_reward(&pool(1), &mut first, 2).unwrap();
        accrue_pool_reward(&pool(1), &mut second, 2).unwrap();
        assert_eq!(
            (first.reserved_unclaimed, second.reserved_unclaimed),
            (10, 50)
        );
        assert_eq!((first.free_budget, second.free_budget), (0, 0));
    }

    #[test]
    fn exhausted_boundary_caps_long_gap_and_preserves_reserved() {
        let mut p = pool(10);
        let mut configs = [config(1, 100)];
        sync_pool_rewards(&mut p, &mut configs, 501).unwrap();
        assert!(p.rewards_exhausted);
        assert_eq!(p.exhausted_at, 101);
        assert_eq!(configs[0].last_reward_time, 101);
        assert_eq!(
            (configs[0].free_budget, configs[0].reserved_unclaimed),
            (0, 100)
        );
        sync_pool_rewards(&mut p, &mut configs, 1000).unwrap();
        assert_eq!(configs[0].emitted_total, 100);
        assert_eq!(configs[0].last_reward_time, 101);
    }

    #[test]
    fn multiple_rewards_stop_at_earliest_boundary() {
        let mut p = pool(3);
        p.reward_count = 2;
        let mut configs = [config(3, 10), config(2, 100)];
        sync_pool_rewards(&mut p, &mut configs, 100).unwrap();
        assert_eq!(p.exhausted_at, 5);
        assert_eq!(
            (configs[0].emitted_total, configs[1].emitted_total),
            (10, 8)
        );
        assert_eq!(
            (configs[0].last_reward_time, configs[1].last_reward_time),
            (5, 5)
        );
        assert_eq!(
            (configs[0].reserved_unclaimed, configs[1].free_budget),
            (10, 92)
        );
    }

    #[test]
    fn zero_shares_do_not_spend_budget_or_backfill() {
        let mut p = pool(0);
        let mut configs = [config(3, 10)];
        sync_pool_rewards(&mut p, &mut configs, 100).unwrap();
        assert!(!p.rewards_exhausted);
        assert_eq!(
            (configs[0].free_budget, configs[0].last_reward_time),
            (10, 100)
        );
        p.total_boosted_shares = 1;
        sync_pool_rewards(&mut p, &mut configs, 102).unwrap();
        assert_eq!(
            (configs[0].free_budget, configs[0].reserved_unclaimed),
            (4, 6)
        );
    }

    #[test]
    fn exhausted_fund_requires_explicit_resume_and_does_not_backfill() {
        let mut p = pool(10);
        let mut configs = [config(2, 4)];
        sync_pool_rewards(&mut p, &mut configs, 50).unwrap();
        assert_eq!(p.exhausted_at, 3);
        assert!(resume_pool_rewards(&mut p, &mut configs, 50).is_err());
        configs[0].free_budget = 20;
        sync_pool_rewards(&mut p, &mut configs, 500).unwrap();
        assert_eq!(configs[0].emitted_total, 4);
        resume_pool_rewards(&mut p, &mut configs, 500).unwrap();
        assert_eq!(configs[0].last_reward_time, 500);
        assert!(resume_pool_rewards(&mut p, &mut configs, 501).is_err());
        sync_pool_rewards(&mut p, &mut configs, 501).unwrap();
        assert_eq!(configs[0].emitted_total, 6);
    }

    #[test]
    fn pause_freezes_index_even_after_fund() {
        let mut p = pool(10);
        let mut configs = [config(2, 10)];
        sync_pool_rewards(&mut p, &mut configs, 3).unwrap();
        p.paused = true;
        let index = configs[0].acc_reward_per_share;
        configs[0].free_budget += 10;
        sync_pool_rewards(&mut p, &mut configs, 100).unwrap();
        assert_eq!(configs[0].acc_reward_per_share, index);
        resume_pool_rewards(&mut p, &mut configs, 100).unwrap();
        sync_pool_rewards(&mut p, &mut configs, 101).unwrap();
        assert_eq!(configs[0].emitted_total, 6);
    }

    #[test]
    fn partial_second_budget_is_reserved_once() {
        let mut p = pool(3);
        let mut configs = [config(5, 2)];
        sync_pool_rewards(&mut p, &mut configs, 100).unwrap();
        assert_eq!(p.exhausted_at, 2);
        assert_eq!(
            (configs[0].free_budget, configs[0].reserved_unclaimed),
            (0, 2)
        );
    }

    #[test]
    fn closing_freezes_every_config_and_cannot_resume() {
        let mut p = pool(10);
        p.reward_count = 2;
        let mut configs = [config(3, 100), config(5, 100)];
        sync_pool_rewards(&mut p, &mut configs, 4).unwrap();
        let emitted = [configs[0].emitted_total, configs[1].emitted_total];
        let reserved = [configs[0].reserved_unclaimed, configs[1].reserved_unclaimed];
        p.closing = true;
        sync_pool_rewards(&mut p, &mut configs, 10_000).unwrap();
        assert_eq!(
            [configs[0].emitted_total, configs[1].emitted_total],
            emitted
        );
        assert_eq!(
            [configs[0].reserved_unclaimed, configs[1].reserved_unclaimed],
            reserved
        );
        assert!(resume_pool_rewards(&mut p, &mut configs, 10_000).is_err());
    }

    #[test]
    fn finalize_requires_all_user_accounts_and_configs_removed() {
        let mut p = pool(0);
        assert!(!p.ready_to_finalize());
        p.closing = true;
        p.reward_count = 0;
        assert!(p.ready_to_finalize());
        p.open_reward_entries = 1;
        assert!(!p.ready_to_finalize());
        p.open_reward_entries = 0;
        p.open_user_stakes = 1;
        assert!(!p.ready_to_finalize());
        p.open_user_stakes = 0;
        p.total_staked = 1;
        assert!(!p.ready_to_finalize());
    }

    #[test]
    fn additional_stake_renews_full_lock_without_downgrading_tier() {
        let days_90 = 7_776_000;
        let first_unlock = next_unlock_time(100, 0, days_90, 0).unwrap();
        let day_89 = 100 + 89 * 86_400;
        let renewed = next_unlock_time(day_89, first_unlock, days_90, 0).unwrap();
        assert_eq!(renewed, day_89 + days_90);
        assert!(renewed > first_unlock);
        assert_eq!(next_unlock_time(100, 0, 0, 60).unwrap(), 160);
        assert!(next_unlock_time(i64::MAX, 0, days_90, 0).is_err());
    }
}
