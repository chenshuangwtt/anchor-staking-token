# Solana Staking

Solana Staking 是基于 Anchor 的 SPL Token 质押与奖励管理应用。用户向质押池存入一种 SPL Token，按有效质押份额分享池级固定释放的奖励；奖励可使用与质押代币不同的 Mint。仓库包含链上 Program、React 前端、管理脚本与测试。

## 核心功能

- 质押、部分或全部解除质押；本金与奖励分别管理。
- 0、30、90、180 天固定锁仓档位及对应 Boost 加成。
- 每池最多 10 种奖励代币；按 Reward Mint 分别累计和领取。
- 奖励金库充值、可用预算与已预留奖励账本；预算耗尽后停止新增释放。
- 管理员暂停、显式恢复、调整奖励配置和两步转移管理权限。
- Closing 清算：用户领取、退出并关闭账户后，管理员移除奖励并最终关闭池子。
- React 页面提供池子列表、池子详情、管理后台、钱包连接及链上交易记录。

奖励速率以**整个池子每秒释放的奖励代币最小单位**计量，不是每枚质押代币的固定收益率。前端的理论 APR 与预计奖励仅供模型估算，不代表实际已结算奖励、市场价格或收益承诺。详细规则见[功能说明](./docs/FEATURES.md)。

## 技术栈

| 层级       | 实现                                                             |
| ---------- | ---------------------------------------------------------------- |
| 链上       | Rust、Anchor 0.32.1、Solana、SPL Token、Associated Token Account |
| 前端       | React、TypeScript、Vite、SWR、Solana wallet-adapter              |
| 脚本与测试 | pnpm、Anchor TypeScript 集成测试、Rust 与前端离线测试            |

## 架构概览

`PoolState` 保存池子管理员、质押 Mint、总本金、有效份额和生命周期状态；每种奖励有独立的 `RewardConfig` 与 Reward Vault。`UserStake` 记录用户本金和锁仓份额，`UserRewardEntry` 记录该用户在某种奖励上的债务与待领取额。Program 派生的 PDA 担任金库权限账户，钱包签名发起操作，前端通过 RPC 读取账户与交易事件。本仓库没有应用后端或索引数据库。

## 快速开始

当前开发配置使用本机 `http://127.0.0.1:8899` Localnet；构建、部署及链上测试在 WSL 执行，Windows 用于编辑和浏览器访问。先阅读[快速开始](./QUICKSTART.md)，确认钱包、Program ID、真实 IDL/Types 与 RPC 一致，再按需启动前端。Devnet 是独立网络，不能复用 Localnet 的账户或部署状态。

## 文档

- [功能说明](./docs/FEATURES.md)：账户、奖励、锁仓、生命周期与清算规则。
- [快速开始](./QUICKSTART.md)：环境、源码与 IDL 同步、构建、部署和前端启动。
- [测试指南](./TESTING.md)：离线测试、写链授权及业务验收范围。

## License

[MIT License](./LICENSE)。
