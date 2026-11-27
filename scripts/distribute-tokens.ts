/**
 * distribute-tokens.ts — 给指定地址分发 staking token
 *
 * 用途：测试多用户质押场景，需要给多个钱包发 token。
 *
 * 用法（数量为人类可读 token 数，脚本自动乘以 10^decimals）：
 *   npx tsx scripts/distribute-tokens.ts <stakingMint> <地址1> <地址2> ... [数量]
 *   npx tsx scripts/distribute-tokens.ts 4dUL9b5E... 7xRk... 3nKB... 500
 *
 * 说明：
 *   - 每个地址创建 ATA（如不存在）并铸造指定数量的 token
 *   - 默认数量 1000 tokens
 *   - 调用者必须是 stakingMint 的 mint authority
 */
import * as anchor from "@coral-xyz/anchor";
import {
  createAssociatedTokenAccount,
  getAccount,
  getMint,
  mintTo,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 2) {
    console.error(
      "用法: npx tsx scripts/distribute-tokens.ts <stakingMint> <地址1> [地址2 ...] [数量]",
    );
    console.error("示例: npx tsx scripts/distribute-tokens.ts 4dUL9b5E... 7xRk... 3nKB... 500");
    process.exit(1);
  }

  // 最后一个参数如果是纯数字则作为数量，否则默认 1000
  const lastArg = args[args.length - 1];
  const hasAmount = /^\d+$/.test(lastArg);
  const amount = hasAmount ? parseInt(lastArg, 10) : 1000;
  const addressArgs = hasAmount ? args.slice(1, -1) : args.slice(1);

  if (addressArgs.length === 0) {
    console.error("错误: 至少需要一个目标地址");
    process.exit(1);
  }

  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const wallet = (provider.wallet as anchor.Wallet).payer;
  const connection = provider.connection;
  const stakingMint = new PublicKey(args[0]);

  // 自动获取 mint 精度
  const mintInfo = await getMint(connection, stakingMint);
  const decimals = mintInfo.decimals;
  const rawAmount = amount * 10 ** decimals;

  console.log("Mint Authority:", wallet.publicKey.toBase58());
  console.log("Staking Mint:", stakingMint.toBase58());
  console.log(`精度: ${decimals} 位小数`);
  console.log(`分发数量: 每个地址 ${amount} tokens (${rawAmount} raw)`);
  console.log("目标地址:", addressArgs.length, "个\n");

  for (const addr of addressArgs) {
    const pubkey = new PublicKey(addr);
    const ata = getAssociatedTokenAddressSync(stakingMint, pubkey, true);

    // 创建 ATA（如已存在则跳过）
    try {
      await getAccount(connection, ata);
      console.log(`  ${addr}  ATA 已存在: ${ata.toBase58()}`);
    } catch {
      await createAssociatedTokenAccount(connection, wallet, stakingMint, pubkey);
      console.log(`  ${addr}  创建 ATA: ${ata.toBase58()}`);
    }

    // 铸造
    await mintTo(connection, wallet, stakingMint, ata, wallet, rawAmount);
    const bal = await getAccount(connection, ata);
    const balRaw = Number(bal.amount);
    const balHuman = balRaw / 10 ** decimals;
    console.log(`    铸造 ${amount} tokens，余额: ${balHuman} tokens (${balRaw} raw)\n`);
  }

  console.log("分发完成");
}

main().catch((e) => {
  console.error("错误:", e.message);
  process.exit(1);
});
