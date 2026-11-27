type IdlAccounts = {
  instructions: readonly {
    name: string;
    accounts: readonly { name: string; writable?: boolean }[];
  }[];
};

/** 发送写账本交易前，拒绝仍把 RewardConfig 编码为只读的旧 IDL。 */
export function assertRewardConfigWritable(idl: IdlAccounts, instructionName: string): void {
  const instruction = idl.instructions.find((item) => item.name === instructionName);
  const rewardConfig = instruction?.accounts.find((account) => account.name === "reward_config");
  if (rewardConfig?.writable !== true) {
    throw new Error(
      `前端 IDL 中 ${instructionName}.reward_config 未标记 writable；请重新生成并同步真实 IDL。`,
    );
  }
}

/** 清算指令必须携带可写的管理员收款账户；旧 IDL 不能发送新版交易。 */
export function assertSurplusCloseAccount(
  idl: IdlAccounts,
  instructionName: "remove_reward" | "close_pool",
  recipientName: "admin_reward_token_account" | "admin_staking_token_account",
): void {
  const instruction = idl.instructions.find((item) => item.name === instructionName);
  const recipient = instruction?.accounts.find((account) => account.name === recipientName);
  if (recipient?.writable !== true) {
    throw new Error(
      `前端 IDL 缺少 ${instructionName}.${recipientName} 可写账户；请先在 WSL 构建并同步真实 IDL。`,
    );
  }
}
