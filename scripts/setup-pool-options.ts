export const U64_MAX = (1n << 64n) - 1n;

export interface SetupPoolOptions {
  stake: string;
  rate: bigint;
  lock: number;
  fund: string;
  decimals: number;
  noStake: boolean;
}

function integer(value: string | undefined, label: string): bigint {
  if (!value || !/^\d+$/.test(value)) throw new Error(`${label} 必须是非负整数`);
  const parsed = BigInt(value);
  if (parsed > U64_MAX) throw new Error(`${label} 超出 u64 范围`);
  return parsed;
}

export function toRawAmount(value: string, decimals: number, label: string): bigint {
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) {
    throw new Error(`${label} 必须是非负十进制 Token 数量`);
  }
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > decimals) throw new Error(`${label} 超出 Mint 小数位精度`);
  const raw =
    BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, "0") || "0");
  if (raw > U64_MAX) throw new Error(`${label} 原始数量超出 u64 范围`);
  return raw;
}

export function parseSetupPoolArgs(args: string[]): SetupPoolOptions {
  const opts: SetupPoolOptions = {
    stake: "500",
    rate: 1n,
    lock: 0,
    fund: "1800000",
    decimals: 6,
    noStake: false,
  };
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === "--no-stake") {
      opts.noStake = true;
      continue;
    }
    if (!["--stake", "--rate", "--lock", "--fund", "--decimals"].includes(flag)) {
      throw new Error(`未知参数: ${flag}`);
    }
    const value = args[++i];
    if (flag === "--stake") opts.stake = value ?? "";
    if (flag === "--fund") opts.fund = value ?? "";
    if (flag === "--rate") opts.rate = integer(value, flag);
    if (flag === "--lock") {
      const lock = integer(value, flag);
      if (lock > 365n * 86_400n) throw new Error("--lock 超过 365 天");
      opts.lock = Number(lock);
    }
    if (flag === "--decimals") {
      const decimals = integer(value, flag);
      if (decimals > 9n) throw new Error("--decimals 必须为 0 到 9");
      opts.decimals = Number(decimals);
    }
  }
  const stakeRaw = toRawAmount(opts.stake, opts.decimals, "--stake");
  const fundRaw = toRawAmount(opts.fund, opts.decimals, "--fund");
  const unit = 10n ** BigInt(opts.decimals);
  if (stakeRaw + 5_000n * unit > U64_MAX || fundRaw + 50_000n * unit > U64_MAX) {
    throw new Error("铸币数量超出 u64 范围");
  }
  if (opts.rate > 0n && fundRaw === 0n) {
    throw new Error("正释放费率必须配置非零奖励预算，才能创建可质押测试池");
  }
  return opts;
}

/** 建池和充值只面向显式指定的持久化本机 8899 RPC。 */
export function assertIsolatedLocalRpc(endpoint: string | undefined): string {
  if (!endpoint)
    throw new Error("必须显式设置 ANCHOR_PROVIDER_URL=http://127.0.0.1:8899（或 localhost:8899）");
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("ANCHOR_PROVIDER_URL 不是有效 URL");
  }
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.port !== "8899" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("建池/充值只允许显式指定本机 HTTP RPC 127.0.0.1:8899 或 localhost:8899");
  }
  return url.toString();
}

/** 用原始 IDL 名称检查建池流程依赖的可写账户。 */
export function assertP2AWritableAccounts(
  instructions: ReadonlyArray<{
    name: string;
    accounts: ReadonlyArray<{ name: string; writable?: boolean }>;
  }>,
): void {
  for (const [instruction, accounts] of [
    ["fund_reward_vault", ["pool_state", "reward_config"]],
    ["claim_reward", ["pool_state", "reward_config"]],
  ] as const) {
    const ix = instructions.find((item) => item.name === instruction);
    if (!ix) throw new Error(`IDL 缺少指令 ${instruction}`);
    for (const name of accounts) {
      const account = ix.accounts.find((item) => item.name === name);
      if (!account) throw new Error(`IDL 指令 ${instruction} 缺少账户 ${name}`);
      if (account.writable !== true) {
        throw new Error(`IDL 指令 ${instruction} 的账户 ${name} 必须可写`);
      }
    }
  }
}
