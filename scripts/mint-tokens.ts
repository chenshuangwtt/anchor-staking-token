/**
 * mint-tokens.ts — 铸造 staking 和 reward token 到当前钱包
 *
 * 用途：创建池子后，需要有 token 才能 stake。此脚本：
 * 1. 创建 stakingMint + rewardMint（默认 6 位小数）
 * 2. 为当前钱包创建 ATA
 * 3. 铸造指定数量的 token
 *
 * 用法（数量为人类可读 token 数，脚本自动乘以 10^decimals）：
 *   npx ts-node scripts/mint-tokens.ts [staking数量] [reward数量] [--decimals 6]
 *   npx ts-node scripts/mint-tokens.ts              # 默认 10000 / 5000000 tokens
 *   npx ts-node scripts/mint-tokens.ts 5000 500000  # 自定义数量
 *   npx ts-node scripts/mint-tokens.ts 10000 5000000 --decimals 9  # 自定义精度
 */
import * as anchor from "@coral-xyz/anchor";
import { createAssociatedTokenAccount, createMint, getAccount, mintTo } from "@solana/spl-token";

function parseArgs() {
  const args = process.argv.slice(2);
  const result: { staking: number; reward: number; decimals: number } = {
    staking: 10000,
    reward: 5000000,
    decimals: 6,
  };
  const positional: number[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--decimals") {
      result.decimals = parseInt(args[++i], 10);
    } else {
      positional.push(parseInt(args[i], 10));
    }
  }
  if (positional[0] !== undefined) result.staking = positional[0];
  if (positional[1] !== undefined) result.reward = positional[1];
  return result;
}

async function main() {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const wallet = (provider.wallet as anchor.Wallet).payer;
  const connection = provider.connection;

  const opts = parseArgs();
  const multiplier = 10 ** opts.decimals;
  const stakingRaw = opts.staking * multiplier;
  const rewardRaw = opts.reward * multiplier;

  console.log("钱包:", wallet.publicKey.toBase58());
  console.log(`精度: ${opts.decimals} 位小数`);
  console.log(
    `铸造数量: staking=${opts.staking} tokens (${stakingRaw} raw), reward=${opts.reward} tokens (${rewardRaw} raw)\n`,
  );

  // 创建 mint（wallet 为 mint authority）
  console.log("创建 Staking Mint...");
  const stakingMint = await createMint(connection, wallet, wallet.publicKey, null, opts.decimals);
  console.log("  地址:", stakingMint.toBase58());

  console.log("创建 Reward Mint...");
  const rewardMint = await createMint(connection, wallet, wallet.publicKey, null, opts.decimals);
  console.log("  地址:", rewardMint.toBase58());

  // 创建 ATA
  console.log("\n创建 ATA...");
  const stakingAta = await createAssociatedTokenAccount(
    connection,
    wallet,
    stakingMint,
    wallet.publicKey,
  );
  console.log("  Staking ATA:", stakingAta.toBase58());

  const rewardAta = await createAssociatedTokenAccount(
    connection,
    wallet,
    rewardMint,
    wallet.publicKey,
  );
  console.log("  Reward ATA:", rewardAta.toBase58());

  // 铸造（数量为 raw 值）
  console.log("\n铸造 Token...");
  await mintTo(connection, wallet, stakingMint, stakingAta, wallet, stakingRaw);
  console.log(`  铸造 ${opts.staking} staking token`);

  await mintTo(connection, wallet, rewardMint, rewardAta, wallet, rewardRaw);
  console.log(`  铸造 ${opts.reward} reward token`);

  // 验证余额
  const stakingBal = await getAccount(connection, stakingAta);
  const rewardBal = await getAccount(connection, rewardAta);

  console.log("═".repeat(50));
  console.log("完成！请保存以下地址，前端创建池子时使用：");
  console.log("═".repeat(50));
  console.log(`Staking Mint:  ${stakingMint.toBase58()}`);
  console.log(`Reward Mint:   ${rewardMint.toBase58()}`);
  console.log(`Staking 余额:  ${Number(stakingBal.amount)} raw (${opts.staking} tokens)`);
  console.log(`Reward 余额:   ${Number(rewardBal.amount)} raw (${opts.reward} tokens)`);
}

main().catch((e) => {
  console.error("错误:", e.message);
  process.exit(1);
});
