# 测试指南

区分离线检查和真实链上测试。离线测试不验证 Solana 账户约束或 SPL Token CPI；Anchor 集成测试会在持久化 8899 上创建账户、空投和转账，必须显式授权。

## 离线检查

项目根目录和 `frontend/` 分别安装依赖后，在 WSL 项目目录运行：

```bash
cargo test -p anchor-staking-token --lib
cargo fmt --all -- --check
pnpm test:offline
cd frontend
pnpm test:unit
pnpm exec tsc --noEmit -p tsconfig.json
pnpm build
```

Rust 单元测试覆盖奖励、预算、Boost 等纯逻辑；`pnpm test:offline` 测试脚本辅助函数与预检；前端测试和构建检查展示、计算与类型。它们都不能代替真实链上验收。

CI 只运行上述离线检查，不执行 `anchor test`、部署或链上写入。目前没有自动化合约安全审计；单元测试和 Devnet 手动验收均不能替代独立安全审计。

## Anchor 集成测试：现有 8899

`pnpm test:integration:existing` 使用 `tsx + Mocha` 运行 `tests/anchor-staking-token.ts`，**不启动 validator、不部署 Program**。但它会写入现有持久化 Localnet。运行前人工确认链上二进制与当前 Rust 源码一致，先在 WSL 执行 `anchor build` 和 `pnpm copy-idl` 取得真实 IDL/Types，确认测试钱包有 SOL。

```bash
cd /root/solana_project/anchor-staking-token
export ANCHOR_PROVIDER_URL=http://127.0.0.1:8899
export ANCHOR_WALLET=/absolute/path/to/existing-test-wallet.json
export P2_TEST_WALLET_PUBKEY="$(solana-keygen pubkey "$ANCHOR_WALLET")"
export P2_TEST_WRITE_APPROVAL=I_ACCEPT_PERSISTENT_8899_TEST_WRITES
pnpm test:integration:existing
```

预检要求显式本机 8899、实际连接端点与配置相同、绝对钱包路径及公钥一致、固定 Program ID、IDL 账户长度和必要指令权限正确。缺少授权会拒绝执行。预检可识别程序账户是否可执行，但**不能**证明其二进制版本与源码相同。不要在当前持久化 8899 上把 `anchor test` 当作上述命令的替代：Anchor CLI 可能在测试授权检查前部署程序。

集成用例创建新的 Pool、Mint、ATA、奖励配置及用户账户，不复用历史池。仅显式清算用例关闭其池子相关账户；Mint、普通 ATA、交易记录以及多数测试池会保留。失败中途没有全局自动清理，后续重跑会继续增加账户和消耗测试 SOL。详细副作用以测试源码为准。

## 隔离与业务验收

当前仓库的写链预检只允许本机 8899；“测试隔离”指使用**新建测试池和专用钱包**，不是自动切到另一个端口或启动第二条链。如需完全独立的测试链，必须先单独配置并审查测试保护，不能直接修改 RPC 环境变量绕过限制。

建议在新池上核对以下账户状态及 Token 余额，而不只看交易成功：

1. 初始化、充值、质押、按 Reward Mint 分别领取与全部解除质押；退出后仍领取已结算历史奖励。
2. 多用户、不同固定 Boost 档位和多奖励配置的份额分配；同 Mint 金库与账本逐项核对。
3. 预算耗尽共同停发，Fund 不自动恢复；Pause 与 RewardsExhausted 下仍能 Claim/Unstake；显式 Resume 后不补算停发区间。
4. Closing 后停止释放，补建已有非零仓位缺失的奖励条目，先领取合法奖励、退出本金、清理用户条目，再提取 Free Budget、移除奖励并 Finalize。
5. 错误 PDA、Mint、Owner、越权管理员、重复领取、余额不足、锁仓期与直接向金库转入未记账 Token 的拒绝和守恒边界。

这些场景的真实链上结果须以执行时的账户、金库和交易证据为准；本指南不固定测试通过数量。旧版本布局的历史池不应作为当前集成测试的输入。不要提交钱包密钥、私有 `.env` 或持久化账本。

## Devnet 手动验收记录

以下为项目所有者报告的 Devnet 手动验收范围，并非本次文档检查重新执行的链上测试：

- Anchor Program 已部署及升级；创建两个独立质押池，并完成 SPL Mint 创建、铸币及奖励金库充值。
- 验证奖励耗尽后由管理员显式恢复，Stake、Unstake 和本金完整返还。
- 验证单奖励、同池双奖励分别 Claim；核对链上奖励计算及 Token 到账金额，完整退出后仍可领取剩余奖励。
- 验证 Closing 下解除质押、领取历史奖励、关闭用户奖励条目与空仓位账户。
- 验证提取剩余可用奖励资金、移除奖励配置、Finalize；已销户池子从页面列表消失。

最新源码已在 WSL 完成 Anchor 构建，并升级至 Devnet 的原 Program ID；项目所有者报告部署 Slot 为 `526784148`。升级后手动复测确认：完全退出后再次质押时 `initial_stake_time` 正确重置；1 枚本金完整返还；同池两种奖励分别领取 0.061 和 0.0305 枚，计算及到账金额正确；双 RewardConfig 读取正常。配套检查为 Rust 单元测试 17/17、前端单元测试 81/81、前端 TypeScript 检查与构建通过。

上述结果是项目所有者在指定 Devnet 池子和账户上的手动业务验收，本次文档整理未重新访问链上；不涵盖 Mainnet、生产级安全审计、长期运行或所有并发及恶意账户组合。
