# P2 链上集成测试操作说明

## 执行边界

当前持久化 Localnet 只使用 `http://127.0.0.1:8899`。`pnpm test:offline` 只运行辅助函数回归测试，不连接 RPC。`pnpm test` 与 `pnpm test:integration:existing` 指向同一套 Anchor 集成用例，默认拒绝写链；不会自动启动 validator 或部署程序。**不要执行 `anchor test`**：Anchor CLI 会先尝试部署，测试内的授权检查来不及阻止这一步。

集成测试开始写链前检查：显式授权值、RPC 地址及实际连接、测试钱包路径及公钥、Program ID、P2-B IDL 账户长度/字段/必要指令与可写账户，并通过 RPC 确认程序账户可执行。仅验证程序账户存在不等于验证链上二进制版本；运行前仍须人工确认 8899 已部署与本地源码对应的程序。Windows 当前已有真实 P2-B IDL/Types，但它们是在本轮 Surplus 新收款账户与事件**之前**生成的。必须先在 WSL 构建新版并单向同步；旧产物会被预检拒绝，不能手工编辑生成文件。

在 **WSL** 已有项目中，由用户先审查旧池兼容性，确认新版程序已经由用户自行部署到 8899，且由 `anchor build` 生成真实 IDL/Types 后，再手动运行：

```bash
cd /root/solana_project/anchor-staking-token
anchor build
pnpm copy-idl
export ANCHOR_PROVIDER_URL=http://127.0.0.1:8899
export ANCHOR_WALLET=/absolute/path/to/existing-test-wallet.json
export P2_TEST_WALLET_PUBKEY=<该钱包的实际公钥>
export P2_TEST_WRITE_APPROVAL=I_ACCEPT_PERSISTENT_8899_TEST_WRITES
pnpm test:integration:existing
```

钱包必须是已存在且允许在持久化 8899 上花费 SOL 的专用测试钱包；将占位路径和公钥换成真实值。不设置开关、RPC 不是本机 8899、钱包公钥不符、IDL 未含新清算账户时测试会在写链前拒绝。此命令不部署；若 8899 程序仍是旧版本，**不要运行**，应先由用户决定升级风险和时机。

## IDL 同步方向

先在 WSL `anchor build`，再只把 WSL 生成产物复制到 Windows；绝不反向复制 Windows 的旧 `target` 或 `frontend/src/lib/idl*` 到 WSL。手动同步示例：

```bash
cd /root/solana_project/anchor-staking-token
dst=/mnt/d/workspace_web/anchor-staking-token
mkdir -p "$dst/target/idl" "$dst/target/types"
cp target/idl/anchor_staking_token.json "$dst/target/idl/anchor_staking_token.json"
cp target/types/anchor_staking_token.ts "$dst/target/types/anchor_staking_token.ts"
cp target/idl/anchor_staking_token.json "$dst/frontend/src/lib/idl.json"
cp target/types/anchor_staking_token.ts "$dst/frontend/src/lib/idl-types.ts"
```

同步 Windows 测试源码到 WSL 时只选 `tests/`、`package.json`、`Anchor.toml` 等本轮必要文件；不要用整目录覆盖命令包含 Windows 的旧生成物。`pnpm copy-idl` 仅在 WSL 的 `anchor build` **之后**从本地生成产物复制到前端。

## 持久化账户副作用

每次 `setupPool` 至少新建 1 个 PoolState、1 个 RewardConfig、3 个 Mint（Staking、Reward、错误 Mint）、2 个金库 ATA、6 个用户/管理员 ATA；另生成 2 个用户 Keypair 并空投，发生质押或奖励初始化时再创建 UserStake 和 UserRewardEntry PDA。多奖励和多池用例还会创建额外 Mint、ATA、RewardConfig、金库与池。测试不会重置链或复用已有测试池。

只有显式清算用例会关闭其对应的 UserStake、UserRewardEntry、RewardConfig、奖励金库、PoolState 和质押金库；其余大多数池、Mint、ATA、用户余额和交易记录会留在 8899。即使清算完成，Mint、普通用户/管理员 ATA 及历史交易仍会保留。测试失败中断时没有全局清理钩子，已创建账户同样保留。不要把此套测试当作无副作用的可重复执行脚本。

## 覆盖矩阵

当前 `tests/anchor-staking-token.ts` 有 **59 个启用**的 Anchor `it` 用例、**2 个跳过**的旧连续 Boost 用例。下表类别允许交叉；“已编写”不代表本轮已在 8899 执行。本轮只运行离线辅助函数测试，**59 个链上用例均未执行/未证明通过**。

| 类别                              | 已编写的真实指令用例                                                                                           | 仍需补充或修复                                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| 多用户及 Boost                    | 双用户质押/领取/退出、比例分配、1x/2x 固定锁仓份额、90 天追加延锁；旧连续 Boost 2 例跳过                       | 多用户不同锁期在完整清算流程中的联合验收                           |
| 两种奖励 Token                    | 添加两种奖励、分别领取、最早预算耗尽共同停发                                                                   | 两用户 × 两奖励的负债守恒与完整销户/Finalize                       |
| Pause / Resume / RewardsExhausted | 余额为零、耗尽、暂停、补款后显式恢复、无历史补发、反序领取                                                     | 高释放率与多配置并发边界的真实链上回归                             |
| Closing / Unstake / Claim         | Closing 禁止新入、锁仓本金退出、退出后领历史奖励、Paused/Exhausted 进入 Closing                                | 两用户两奖励的完整清算顺序与余额断言                               |
| 用户账户清理与 Finalize           | 关闭用户奖励/质押 PDA、错误前置条件、关闭池并回收部分租金                                                      | 多用户、多奖励完整 Finalize；失败中断后的清理路径                  |
| 非管理员与跨 Pool 权限            | Pause、Resume、改奖励率/Boost、BeginClose、ClosePool 权限；多池用户状态隔离                                    | 跨 Pool 错配 RewardConfig、Vault、UserRewardEntry 的系统性拒绝矩阵 |
| 重复操作与错误账户                | 重复 Pause/BeginClose/Claim、零金额、错误 Mint、他人 UserStake、未结算销户                                     | 更多错误账户组合及重复销户                                         |
| Surplus 直接转账                  | 直接转入不增加预算；Closing 后同交易回收奖励和质押 Surplus 并销户；双奖励隔离、权限、错误账户、Dust 与超大整数 | 新版程序部署后在真实 8899 上执行；多用户多奖励共同清算仍需扩展     |

Surplus 归属策略：外部直接转账不计入 `free_budget`。在 Closing 且全部用户账户、本金、有效份额、奖励预留与待付账本清零后，由**当前管理员**确认，未记账余额转入其同 Mint Token Account。链上不能从金库余额证明原转账人的所有权；请在实际部署前确认此策略。`remove_reward` 和 `close_pool` 的 Transfer 与 CloseAccount 在同一 Solana 事务内执行，失败时整体回滚。PoolState/RewardConfig 布局不变，但两条指令新增收款账户，因此必须重新 `anchor build`、同步 IDL/Types、由用户自行升级 Program，旧客户端需要更新。新 P2-B 池账户可复用；旧 P1/P2-A 布局不能因本轮改动而自动兼容。

旧的负例辅助函数会吞掉自身的 `expect.fail()`，导致实际成功也可能算通过；现已要求实际拒绝且 Anchor 错误码精确匹配。因此以前任何声称通过的负例都应在真实 P2-B 程序上重跑，不能把 Mock/离线测试视作链上验证。
