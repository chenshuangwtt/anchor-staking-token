/**
 * 链上错误码翻译（中文界面文案）
 *
 * Anchor 程序定义了自定义错误枚举（StakingError），每个错误有唯一编号。
 * 交易失败时，Solana 返回的错误信息包含错误编号但不包含中文描述。
 * 本模块将错误编号映射为用户友好的中文提示，用于 toast 通知。
 */

const ERROR_MAP: Record<number, string> = {
  6000: "质押池已暂停",
  6001: "数量必须大于零",
  6002: "数值溢出，请联系管理员",
  6003: "时间戳异常，请重试",
  6004: "奖励金库余额不足，请先充值",
  6005: "没有可领取的奖励",
  6006: "解除质押数量超过质押余额",
  6007: "无权限操作",
  6008: "无效的质押代币 Mint",
  6009: "无效的奖励代币 Mint",
  6010: "无效的代币账户所有者",
  6011: "无效的质押金库地址",
  6012: "无效的奖励金库地址",
  6013: "无效的金库权限账户",
  6014: "无效的用户质押账户",
  6015: "未满足最低锁仓期，请等待解锁",
  6016: "质押池无法关闭：仍有质押余额或金库未清空",
  6017: "奖励配置不属于该池",
  6018: "该奖励代币 Mint 已添加",
  6019: "已达最大奖励代币数量",
  6020: "奖励金库仍有余额，请先提取",
  6021: "无效的用户奖励条目",
  6022: "Boost 配置无效：max_boost_bps 必须不小于 10000",
  6023: "无效的管理员地址",
  6024: "奖励预算已耗尽，需充值并由管理员恢复",
  6025: "质押池已暂停",
  6026: "质押池已运行",
  6027: "启用的奖励配置预算不足",
  6028: "质押池关闭中，不能进行此操作",
  6029: "质押池已进入关闭中状态",
  6030: "仍有用户账户未关闭",
  6031: "仓位或奖励条目尚未结清",
};

export function translateError(err: unknown): string {
  const s = String(err);

  // 匹配 Anchor 格式: "Error Number: 6015"
  const match = s.match(/Error Number: (\d+)/);
  if (match) {
    const code = parseInt(match[1], 10);
    if (ERROR_MAP[code]) return ERROR_MAP[code];
  }

  // 匹配 Solana 原生格式: "custom program error: 0x177F" (十六进制)
  const hexMatch = s.match(/custom program error: 0x([0-9a-fA-F]+)/);
  if (hexMatch) {
    const code = parseInt(hexMatch[1], 16);
    if (ERROR_MAP[code]) return ERROR_MAP[code];
  }

  // 特殊处理：用户在钱包弹窗中取消了交易
  if (/User rejected|User denied|rejected by user|cancelled by user/i.test(s)) {
    return "用户取消了钱包签名，交易未发送";
  }

  if (/blockhash not found|BlockhashNotFound|block height exceeded|TransactionExpired/i.test(s)) {
    return "交易区块哈希已过期，请刷新状态后重试";
  }

  if (/Failed to fetch|fetch failed|Network request failed|ECONNREFUSED|HTTP 429|HTTP 503/i.test(s)) {
    return `RPC 网络请求失败：${s.slice(0, 100)}`;
  }

  // 兜底：截取前 120 个字符
  return s.slice(0, 120);
}
