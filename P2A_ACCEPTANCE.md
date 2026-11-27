# P2-A 隔离链验收手册

> **历史 P2-A 隔离验收记录，不是当前操作指南。** 本页的 9900 流程、旧池与部署状态描述已过期；当前环境请看 [README.md](./README.md) 和 [tests/README.md](./tests/README.md)。不要直接执行下列命令。

以下内容保留当时的人工隔离 Localnet 验收记录。

## 兼容边界

P2-A 的 `PoolState` 账户数据从 175 字节增至 184 字节，字段在 `paused` 后插入。旧账户无法按新布局反序列化；同一 Program ID 在 8899 上直接升级后，旧池的 Claim、Unstake、Fund 等都可能在账户反序列化阶段失败，已有本金与奖励不能靠前端的 Legacy 隔离功能取回。**先在独立链验收，不在 8899 上升级。** 不为旧测试池做隐式迁移。

## 1. 同步源码

在 WSL 中手动同步 Windows 代码；不带 `--delete`，不复制 Windows 的 `target`、`node_modules`、钱包或账本：

```bash
cd /root/solana_project/anchor-staking-token
rsync -av /mnt/d/workspace_web/anchor-staking-token/programs/ ./programs/
rsync -av /mnt/d/workspace_web/anchor-staking-token/scripts/ ./scripts/
rsync -av /mnt/d/workspace_web/anchor-staking-token/tests/ ./tests/
rsync -av /mnt/d/workspace_web/anchor-staking-token/shared/ ./shared/
rsync -av /mnt/d/workspace_web/anchor-staking-token/frontend/src/ ./frontend/src/
rsync -av /mnt/d/workspace_web/anchor-staking-token/frontend/tests/ ./frontend/tests/
cp /mnt/d/workspace_web/anchor-staking-token/package.json /mnt/d/workspace_web/anchor-staking-token/pnpm-lock.yaml ./
cp /mnt/d/workspace_web/anchor-staking-token/frontend/package.json /mnt/d/workspace_web/anchor-staking-token/frontend/pnpm-lock.yaml ./frontend/
pnpm install --frozen-lockfile
```

`rsync` 未带删除选项。旧 `BatchClaimModal.tsx` 与 `lib/batch.ts` 若仍留在 WSL，核对文件后可交互确认删除，仅清理这两个已废弃的前端文件：

```bash
rm -i frontend/src/components/BatchClaimModal.tsx frontend/src/lib/batch.ts
```

## 2. 构建

```bash
anchor build
```

检查 `target/idl/anchor_staking_token.json` 与 `target/types/anchor_staking_token.ts` 确实由此次构建生成，且 Program ID 与 `Anchor.toml`、`declare_id!` 一致。构建不是部署。

## 3. 同步真实 IDL 与类型

```bash
pnpm copy-idl
(cd frontend && pnpm install --frozen-lockfile && pnpm test:unit && pnpm build)
```

不能用手写 JSON 或旧 P1 IDL 代替构建产物。前端 `PoolState` coder 应为 184 字节、`RewardConfig` 应为 225 字节。

## 4. 在隔离链执行 Anchor 集成测试

先在**单独终端**启动独立验证器；请先确认 9900/9901 未被其他服务占用：

```bash
solana-test-validator --ledger /tmp/anchor-staking-p2a-9900-ledger --rpc-port 9900
```

在另一个 WSL 终端执行；新钱包路径若已存在，先改用另一个路径，勿覆盖：

```bash
cd /root/solana_project/anchor-staking-token
export P2A_RPC=http://127.0.0.1:9900
export ANCHOR_PROVIDER_URL="$P2A_RPC"
export ANCHOR_WALLET=/tmp/anchor-staking-p2a-admin-9900.json
solana-keygen new --no-bip39-passphrase --outfile "$ANCHOR_WALLET"
solana airdrop 10 "$(solana-keygen pubkey "$ANCHOR_WALLET")" --url "$P2A_RPC"
pnpm test:offline
anchor test --skip-local-validator --skip-build --provider.cluster "$P2A_RPC" --provider.wallet "$ANCHOR_WALLET"
```

`anchor test` 在运行 TypeScript 测试前会向目标链部署程序。**必须保留显式 `--provider.cluster` 与 `--skip-local-validator`**，并核对终端显示的 RPC 是 9900；不能只依赖测试内的 8899 拦截。测试脚本也会拒绝 9000 以下的 RPC。测试中只等待几秒，不推进 8899 时钟，也不等待 30/90/180 天。

## 5. 部署用于手工验收的新版程序

第 4 步的 Anchor 测试已经部署到隔离链。如需单独确认部署或重启独立验证器后重新部署，只在 9900 上执行：

```bash
anchor deploy --provider.cluster http://127.0.0.1:9900 --provider.wallet /tmp/anchor-staking-p2a-admin-9900.json
solana program show 622xVyjYR8WRx4WcsoFhonE46PmVfcszreZ1nTA12Rnz --url http://127.0.0.1:9900
```

若 Program ID 不符，先检查构建产物及程序 keypair，不要自动 `anchor keys sync` 到旧 8899 项目状态。

## 6. 创建 P2-A 测试池

脚本在发送交易前验证隔离 RPC、新 IDL、已部署 Program、参数范围；使用同一管理员钱包创建两种 Mint、质押金库、奖励配置、奖励金库，充值并显式 Resume。初始 Stake 可关闭：

```bash
pnpm setup-pool --stake 0.01 --rate 1000 --fund 0.01 --lock 0 --decimals 6
```

`--rate` 是**整个池每秒释放的奖励 Token 最小单位整数**；上例 0.01 Reward Token = 10,000 原始单位，理论上约 10 秒耗尽。脚本打印 Pool、Mint、RewardConfig、Vault、管理员和预算地址/状态。每次执行都会创建一组新测试 Mint 与新 Pool；不要在已有池上反复运行来“恢复”。补款使用 `pnpm fund-vault <POOL> <REWARD_MINT> <数量>`，Fund 不自动 Resume。

## 7. 前端验收

仍在 WSL 中启动前端，但显式覆盖 `.env.localnet` 的旧 8899 值：

```bash
cd frontend
VITE_SOL_RPC_URL=http://127.0.0.1:9900 VITE_SOL_NETWORK=localnet pnpm dev:localnet --host 0.0.0.0
```

Windows 浏览器访问 Vite 实际打印的地址。钱包网络也要设为同一个 9900 RPC；使用**独立测试钱包**和新 Mint 的质押 Token。若浏览器钱包不是脚本管理员，管理操作须由管理员钱包完成，质押 Token 需单独分配。逐项验收：Active、预算与 Pending、Claim；等待预算耗尽后确认 RewardsExhausted、Stake 禁止、Claim 历史奖励、普通 Unstake 安全退出；Fund 后仍停发，管理员 Resume 后从新时间释放；另测 Paused → Fund → Resume。多奖励配置在集成测试中验证共同停发边界。

未执行上述链上步骤前，只能说 Windows 静态与单元测试通过，不能声称 P2-A 已通过 Localnet 验收。
