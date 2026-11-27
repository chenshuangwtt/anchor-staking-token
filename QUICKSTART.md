# 快速开始

本文档面向已有 Solana 开发环境的本地运行。当前项目使用 `http://127.0.0.1:8899` Localnet；下列部署、建池和充值操作会写入持久化链，请先核对目标 RPC 与钱包。测试授权和副作用另见[测试指南](./TESTING.md)。

## 环境依赖

- WSL Ubuntu：Rust、Solana CLI、`cargo-build-sbf`、Anchor CLI 0.32.1、Node.js、pnpm。参考已用环境为 Rust 1.89、Solana CLI 3.1.14、Node.js 25.2.1；仓库声明 pnpm 9.15.4。
- Windows：源码编辑与浏览器，安装支持 Solana 的钱包插件。Windows 不负责 Anchor SBF 构建。
- 项目根目录和 `frontend/` 各有独立 `package.json` 与 lockfile，需要分别安装依赖。

```bash
cd /root/solana_project/anchor-staking-token
pnpm install --frozen-lockfile
cd frontend && pnpm install --frozen-lockfile
```

## Localnet 与 Program

`Anchor.toml` 默认是 Localnet，Program ID 为 `622xVyjYR8WRx4WcsoFhonE46PmVfcszreZ1nTA12Rnz`。在 WSL 启动或复用**自己已经配置**的持久化 Surfpool 8899 服务。仓库没有版本化的 Surfpool 启动参数或数据目录，不能用临时空链或 reset 命令替代原服务。确认 RPC 可读：

```bash
solana slot --url http://127.0.0.1:8899
solana program show 622xVyjYR8WRx4WcsoFhonE46PmVfcszreZ1nTA12Rnz --url http://127.0.0.1:8899
```

第二条命令只检查当前链是否有该 Program，不证明链上二进制与本地源码相同。部署前核对 `Anchor.toml`、Rust `declare_id!`、生成的 IDL 地址及升级权限钱包。`ANCHOR_WALLET` 要指向**已有**钱包的绝对路径：

```bash
cd /root/solana_project/anchor-staking-token
anchor build
pnpm copy-idl
export ANCHOR_PROVIDER_URL=http://127.0.0.1:8899
export ANCHOR_WALLET=/absolute/path/to/existing-wallet.json
# 仅在确认需要升级、旧池兼容影响和钱包权限后手动执行：
anchor deploy --provider.cluster "$ANCHOR_PROVIDER_URL" --provider.wallet "$ANCHOR_WALLET"
```

`pnpm copy-idl` 从本次 WSL `anchor build` 的 `target/idl/`、`target/types/` 复制真实生成物到 `frontend/src/lib/`；不要手改 IDL，也不要用 Windows 的旧生成物覆盖 WSL。相同 Program ID 的升级不会迁移旧布局账户，旧测试池可能无法被新指令读取或退出。

## Windows 与 WSL 源码同步

Windows 工作区为 `D:\workspace_web\anchor-staking-token`，在 WSL 下通常是 `/mnt/d/workspace_web/anchor-staking-token`。手动同步**本次修改的源码与文档**，保留 WSL 的钱包、私有环境文件、`target/` 和持久化链数据。例如在 WSL 核对两端路径后同步 Rust 源码：

```bash
WIN=/mnt/d/workspace_web/anchor-staking-token
WSL=/root/solana_project/anchor-staking-token
test -d "$WIN/programs" && test -d "$WSL/programs"
rsync -av "$WIN/programs/" "$WSL/programs/"
```

其他源码目录按需同向同步；前端源码同步时须排除 `frontend/src/lib/idl.json` 与 `idl-types.ts`。在 WSL 完成 `anchor build` 后若需让 Windows 获取最新生成物，只允许从 WSL 向 Windows 复制：

```bash
cp "$WSL/target/idl/anchor_staking_token.json" "$WIN/frontend/src/lib/idl.json"
cp "$WSL/target/types/anchor_staking_token.ts" "$WIN/frontend/src/lib/idl-types.ts"
```

这两份前端产物由真实 WSL 构建提供；若同时需要 Windows 的 `target/` 产物，另行从 WSL 单向复制，不反向覆盖。

## 建池与前端

Program 已部署、钱包有 SOL 且 RPC 已确认后，可在前端创建池子并添加奖励，或使用根目录的 `pnpm setup-pool` 创建**全新**测试 Mint、ATA、Pool、RewardConfig 并充值、恢复和可选质押：

```bash
cd /root/solana_project/anchor-staking-token
export ANCHOR_PROVIDER_URL=http://127.0.0.1:8899
export ANCHOR_WALLET=/absolute/path/to/existing-wallet.json
pnpm setup-pool --stake 0.01 --rate 1000 --fund 1 --decimals 6
```

`--stake`、`--fund` 为人类可读 Token 数量，`--rate` 为全池每秒奖励**最小单位**整数；可选 `--lock` 为池最低质押秒数，`--no-stake` 跳过初始质押。脚本只允许显式本机 8899 RPC，执行会创建账户和铸币；失败也不保证回滚此前已确认的交易。给已有池充值可用 `pnpm fund-vault <POOL> <REWARD_MINT> <数量>`，充值不会自动 Resume。

前端在 WSL 启动，Windows 浏览器访问 Vite 打印的端口：

```bash
cd /root/solana_project/anchor-staking-token/frontend
pnpm dev:localnet --host 0.0.0.0
```

默认端口为 `5173`，被占用时以终端实际地址为准。连接钱包时确认钱包网络也指向本机 8899。`frontend/.env.example` 的 `VITE_SOL_NETWORK` 只决定初始网络；浏览器已保存的网络选择可能覆盖它。实际端点由 `frontend/src/lib/network.ts` 选择，Localnet 为 `http://localhost:8899`；设置 `VITE_SOL_RPC_URL` **不会**改变当前应用连接地址。

Devnet 为 `https://api.devnet.solana.com`，可用 `pnpm dev:devnet --host 0.0.0.0` 启动前端，但先确认 Devnet 已部署匹配的 Program、IDL 和钱包资产。不要把 Localnet Pool 地址、余额或升级权限状态当作 Devnet 状态；部署 Devnet 需明确切换 `ANCHOR_PROVIDER_URL` 并单独确认钱包权限。

## 常见配置问题

- RPC 不通：确认持久化 Surfpool 服务、端口及 WSL 到 Windows 的访问；不要通过重置账本排障。
- `Program not found`：检查当前网络上的 Program ID 与部署状态；不要只凭前端 IDL 推断已部署。
- `Account not found` 或解码失败：检查 WSL 真实 IDL/Types 与链上程序版本，旧布局池不能按新版账户结构直接读取。
- 钱包交易失败：核对钱包连接的网络、余额、签名账户与 Anchor 管理员身份；建池脚本不会自动选择其他钱包。
- 前端网络与预期不符：检查页面网络选择及浏览器保存的 `solana-network`，并以 `frontend/src/lib/network.ts` 的端点为准。
