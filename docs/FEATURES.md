# 功能说明

本文档描述当前链上 Program 和前端已实现的业务规则。数量均以对应 SPL Token 的最小单位在链上记账；不同 Mint 的余额不相加，也不推导市场价格。

## 质押池与账户

管理员创建 `PoolState`，指定质押 Mint、质押金库及池最低质押期限。每个池最多有 10 个 `RewardConfig`，每项绑定一种独立的 Reward Mint、奖励金库及释放速率。质押 Mint 不能与 Reward Mint 相同，以隔离本金和奖励资金。

| 账户              | 主要内容                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `PoolState`       | 管理员、质押 Mint/金库、总本金、有效份额、奖励数量、生命周期状态、未关闭用户账户计数。   |
| `UserStake`       | 用户、池子、本金、固定锁仓期限、解锁时间、Boost bps 和有效份额。                         |
| `RewardConfig`    | 奖励 Mint/金库、每秒速率、累计奖励索引、结算时间、Free/Reserved/Pending 账本与累计计数。 |
| `UserRewardEntry` | 用户在单个奖励配置上的精确 Reward Debt、取整余数和已结算待领取额。                       |

金库是由 `vault_authority = PDA(["vault_authority", pool])` 控制的 ATA。其他主要 PDA 为 `UserStake(["user_stake", pool, user])`、`RewardConfig(["reward_config", pool, reward_mint])` 和 `UserRewardEntry(["user_reward", user, reward_config])`。Program 以 PDA seeds 签署从金库出款的 SPL Token CPI；用户转入时由用户签名。各指令校验账户归属、Mint、金库地址与权限。

## 质押、退出与锁仓

用户在 Active 池调用 `stake` 或 `stake_with_lock`，将质押 Token 转入独立质押金库。一个用户在一个池有一个 `UserStake`；质押/解除质押时提交全部现有奖励配置和对应用户条目，先按旧份额结算奖励，再改变份额。首次参与某项奖励前须建立 `UserRewardEntry`。

锁仓档位固定为 0 / 30 / 90 / 180 天，对应 10,000 / 12,000 / 15,000 / 20,000 bps，即 1.0 / 1.2 / 1.5 / 2.0 倍。有效份额按 `floor(本金最小单位 × boost_bps / 10,000)` 计算；倍率不会随时间自动递减。池最低质押期限可独立设置，最长 365 天。追加质押必须保持原档位，并将整个仓位解锁时间延至原解锁时间与“本次质押时间 + max(档位期限, 池最低期限)”的较晚值。

Active 下普通 `unstake` 检查池最低期限与解锁时间，可部分或全部退出；部分退出保留档位，全部退出重置档位。Paused、RewardsExhausted、Closing 下普通退出免等待锁仓到期，但仍先结算历史奖励。退出本金和 Claim 奖励是独立操作；全部退出后 `UserStake` 不自动关闭，已结算 Pending 仍可领取。`emergency_withdraw` 可在非 Closing 时放弃奖励取回本金，不等同普通退出。

## 固定释放与奖励分配

每个 `RewardConfig.reward_rate_per_second: u64` 是**全池每秒释放的该 Reward Mint 最小单位数**，只能配置非负整数。例如奖励 Mint 有 6 位 decimals 且 rate 为 1，全池理论释放为 0.000001 Token/秒，实际各用户按份额分配。Boost 用户的份额比例影响分配，但不增加全池总释放量。

Program 根据 `Clock.unix_timestamp` 在指令执行时懒结算，没有后台定时器。Active 且全池有效份额大于零时，对每项奖励计算：

```text
本次理论释放 = reward_rate_per_second × 距上次结算秒数
本次可承诺释放 = min(本次理论释放, free_budget)
索引增量 = floor(本次可承诺释放 × 10^12 / total_boosted_shares)
acc_reward_per_share += 索引增量
```

每项奖励有独立的索引、速率和预算。`10^12` 只是索引精度，不是费率分母。若多个正在释放的配置中有一项先耗尽，整个池在**最早耗尽边界**共同停发；交易触发结算时才把耗尽状态写入链上。空池期间不消耗预算，不给后来用户补发空池期间的释放。整数取整可能留下不足一最小单位的余量。

## Reward Debt 与领取

用户条目保存 `reward_debt = 当前有效份额 × 当前索引` 的精确分子；结算时计算 `有效份额 × 当前索引 - reward_debt + reward_fraction`，除以 `10^12` 得到新增整数 Pending，余数保留到 `reward_fraction`。结算后更新债务快照，改变份额时也重建快照，避免把新份额追溯到旧时间段。`pending_reward` 是**链上已结算待领取**，不是前端实时预估。

用户通过单个 `claim_reward` 指定一个 RewardConfig，先结算当前奖励，再从该奖励金库转账并清零本条目的 Pending；多种 Reward Mint 分别领取，没有批量领取指令。Paused、RewardsExhausted、Closing 不再产生新奖励，但允许领取此前合法取得的奖励。无 Pending 或金库无法覆盖账本时整笔交易失败，不会把别人的预留额改给先到者。

管理员新增 Reward Mint 时，新配置的累计索引从零开始，因此不会为上线前的时间补发奖励。已有仓位若缺少这项 `UserRewardEntry`，必须在改变份额前初始化；新条目以零债务开始，保留该仓位自新配置开始释放以来的合法份额。`init_user_reward` 在 Closing 仍可为**本人已有且本金/份额均非零**的仓位补建缺失条目，须提供对应只读 `UserStake` PDA。Closing 冻结索引，不会重启释放。用户要先补建缺失条目，再领取或完整退出；若先退出至零，Closing 下不能再补建，`unstake` 本身也要求当前每项奖励都有条目。

## 奖励金库与资金账本

`fund_reward_vault` 允许持有对应奖励 Token 的签名者从自己的同 Mint Token Account 转入 Reward Vault，同时增加 `free_budget`。任何人直接向金库 ATA 转账只会增加实际余额，**不会**增加 Free Budget，也不会自动变为用户奖励。

| 字段                           | 资金含义                                                           |
| ------------------------------ | ------------------------------------------------------------------ |
| `free_budget`                  | 已授权但尚未释放的可用预算；管理员提取只能动用这部分。             |
| `reserved_unclaimed`           | 已释放、尚未支付的奖励，包含尚未落到用户 Pending 的索引取整余量。  |
| `settled_pending_total`        | 已结算到所有用户 Pending、尚未领取的合计，属于 Reserved 的一部分。 |
| `emitted_total` / `paid_total` | 各奖励配置累计已释放/已支付，供账本守恒校验。                      |

基本资金约束是 `reward_vault.amount >= free_budget + reserved_unclaimed`，且 `settled_pending_total <= reserved_unclaimed`。释放从 Free 转入 Reserved，领取从 Pending 与 Reserved 同时扣减；多用户未领取负债不因领取先后重新分配。全池有效份额归零时，无法领取的索引 dust 可从 Reserved 回到 Free；用户仍可领取的 Pending 不被回收。不同 Reward Mint 的 Free、Reserved 和支付彼此独立。异常余额或整数溢出会使相关指令失败，不会跨 Mint 代付。

## 生命周期

| 状态             | 新质押 | 新释放           | Claim 历史奖励 | 普通解除质押     | Fund | 后续                             |
| ---------------- | ------ | ---------------- | -------------- | ---------------- | ---- | -------------------------------- |
| Active           | 允许   | 有份额、有预算时 | 允许           | 允许，受锁仓约束 | 允许 | 可暂停或进入 Closing             |
| Paused           | 禁止   | 停止             | 允许           | 允许，免等待     | 允许 | 管理员恢复或进入 Closing         |
| RewardsExhausted | 禁止   | 停止             | 允许           | 允许，免等待     | 允许 | 补款后管理员恢复，或进入 Closing |
| Closing          | 禁止   | 永久停止         | 允许           | 允许，免等待     | 禁止 | 只进行清算，不可恢复             |

Paused 与 RewardsExhausted 是不同标志；Closing 优先且不可逆。`pause` 先结算再停发；`begin_close` 从运行、暂停或耗尽状态先结算可结算区间，再永久冻结索引。充值不会自动恢复。管理员调用 `unpause` 显式恢复时，所有正费率配置都要有 Free Budget，且把结算时间基准设为恢复时刻，不补发停发期间的奖励。

## 清算与账户关闭

Closing 下不能新增质押、奖励配置、注资或恢复释放。用户先补齐仍缺的奖励条目，再按各 Mint 领取历史奖励、完整取回本金；用户逐个关闭已结清的 `UserRewardEntry`，只有**全池**奖励条目数为零且仓位为空时才能关闭 `UserStake`。这些用户账户不会因管理员点击 Finalize 自动关闭；用户不配合可能延迟最终销户。

管理员仅能提取各配置的 Free Budget，不能动用 Reserved。全部用户账户已关闭、奖励负债为零后，逐项 `remove_reward` 关闭 RewardConfig 和奖励金库；未记账的奖励金库 Surplus 仅在 Closing 且清算条件满足时转给当前管理员的同 Mint 账户。最后 `close_pool` 要求 Closing、总本金与有效份额为零、奖励配置数和未关闭用户账户数均为零；如质押金库有外部直接转入的 Surplus，则同交易转给当前管理员的质押 Mint 账户，再关闭质押金库和 PoolState。普通用户 ATA、Mint 和钱包不由这些指令关闭。

## 管理员与前端

管理员可添加/移除奖励配置、调整速率、暂停/恢复、提取 Free Budget、发起 Closing 与最终销户。管理权限通过 `transfer_admin` 提议、由目标地址 `accept_admin` 接受；普通用户不能代替管理员执行受限指令。充值可由任意签名持币者发起；Claim、退出和自身账户清理由用户本人签名。

前端提供公开质押池列表、详情页与管理后台。列表展示池子状态、多奖励摘要与可验证的创建 Slot；详情页分别展示质押仓位、各奖励预算、已结算 Pending、预计未结算收益以及按 Mint 领取操作。理论 APR 在缺少可靠币价时不能作为真实投资年化收益。交易记录展示链上事件、交易签名与能可靠识别的奖励 Mint；历史数据无法确认 Mint 时不猜测币种。管理后台选池后加载对应配置，提供奖励、Boost、状态及清算操作。前端交易仍由钱包签名，链上账户才是最终状态来源。
