import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { expect } from "chai";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccount,
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  mintTo,
  transfer,
} from "@solana/spl-token";
import {
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
} from "@solana/web3.js";
import { AnchorStakingToken } from "../target/types/anchor_staking_token";
import {
  findVaultAuthority as findVaultAuthorityPda,
  findUserStake as findUserStakePda,
  findRewardConfig as findRewardConfigPda,
  findUserReward as findUserRewardPda,
} from "../shared/pda";
import { expectRejects } from "./expect-rejects";
import { assertIntegrationPermission, assertP2BIdl, readP2BAccountSizes } from "./integration-preflight";
import { installUniqueTestTransactions } from "./unique-test-transactions";
import { waitForChainSecond } from "./chain-clock";

describe("anchor-staking-token", () => {
  anchor.setProvider(anchor.AnchorProvider.env());

  const provider = anchor.getProvider() as anchor.AnchorProvider;
  // 先校验显式写入许可、RPC 与钱包；未授权时不注册任何写链用例。
  assertIntegrationPermission(
    process.env,
    provider.connection.rpcEndpoint,
    provider.wallet.publicKey.toBase58(),
  );
  const connection = provider.connection;
  const program = anchor.workspace.AnchorStakingToken as Program<AnchorStakingToken>;
  assertP2BIdl(
    program.rawIdl,
    program.programId.toBase58(),
    readP2BAccountSizes(program.coder.accounts),
  );
  installUniqueTestTransactions(provider);
  before(async () => {
    const info = await connection.getAccountInfo(program.programId, "confirmed");
    if (!info?.executable) throw new Error("8899 上的目标 Program 不存在或不可执行；未开始写链测试");
  });
  const payer = (provider.wallet as anchor.Wallet).payer;
  const admin = payer;

  const rewardRate = new anchor.BN(1);
  const userStakeAmount = new anchor.BN(100_000_000);

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  async function airdrop(pubkey: PublicKey) {
    const sig = await connection.requestAirdrop(pubkey, LAMPORTS_PER_SOL);
    const latest = await connection.getLatestBlockhash();
    await connection.confirmTransaction({ signature: sig, ...latest }, "confirmed");
  }

  // PDA 推导辅助（复用 shared/pda.ts）
  function findRewardConfig(pool: PublicKey, rewardMint: PublicKey) {
    return findRewardConfigPda(pool, rewardMint, program.programId)[0];
  }

  function findUserReward(user: PublicKey, rewardConfig: PublicKey) {
    return findUserRewardPda(user, rewardConfig, program.programId)[0];
  }

  function findUserStake(pool: PublicKey, user: PublicKey) {
    return findUserStakePda(pool, user, program.programId)[0];
  }

  function findVaultAuthority(pool: PublicKey) {
    return findVaultAuthorityPda(pool, program.programId)[0];
  }

  async function setupPool(options?: {
    rewardRate?: anchor.BN;
    rewardFunding?: number;
    userInitialStakeTokens?: number;
    minStakeDuration?: number;
  }) {
    const poolState = Keypair.generate();
    const user = Keypair.generate();
    const secondUser = Keypair.generate();

    await airdrop(user.publicKey);
    await airdrop(secondUser.publicKey);

    const stakingMint = await createMint(connection, payer, admin.publicKey, null, 6);
    const rewardMint = await createMint(connection, payer, admin.publicKey, null, 6);
    const wrongMint = await createMint(connection, payer, admin.publicKey, null, 6);

    const vaultAuthority = findVaultAuthority(poolState.publicKey);
    const stakingVault = getAssociatedTokenAddressSync(stakingMint, vaultAuthority, true);
    const rewardVault = getAssociatedTokenAddressSync(rewardMint, vaultAuthority, true);
    const rewardConfig = findRewardConfig(poolState.publicKey, rewardMint);

    const userStakingAta = await createAssociatedTokenAccount(
      connection,
      payer,
      stakingMint,
      user.publicKey,
    );
    const userRewardAta = await createAssociatedTokenAccount(
      connection,
      payer,
      rewardMint,
      user.publicKey,
    );
    const secondUserStakingAta = await createAssociatedTokenAccount(
      connection,
      payer,
      stakingMint,
      secondUser.publicKey,
    );
    const secondUserRewardAta = await createAssociatedTokenAccount(
      connection,
      payer,
      rewardMint,
      secondUser.publicKey,
    );
    const adminRewardAta = await createAssociatedTokenAccount(
      connection,
      payer,
      rewardMint,
      admin.publicKey,
    );
    const wrongUserStakingAta = await createAssociatedTokenAccount(
      connection,
      payer,
      wrongMint,
      user.publicKey,
    );

    await mintTo(
      connection,
      payer,
      stakingMint,
      userStakingAta,
      admin,
      options?.userInitialStakeTokens ?? 1_000_000_000,
    );
    await mintTo(connection, payer, stakingMint, secondUserStakingAta, admin, 1_000_000_000);
    await mintTo(connection, payer, wrongMint, wrongUserStakingAta, admin, 1_000_000_000);
    await mintTo(
      connection,
      payer,
      rewardMint,
      adminRewardAta,
      admin,
      options?.rewardFunding ?? 10_000_000_000,
    );

    // 初始化池子（不再包含奖励参数）
    await program.methods
      .initializePool(new anchor.BN(options?.minStakeDuration ?? 0))
      .accounts({
        admin: admin.publicKey,
        poolState: poolState.publicKey,
        stakingMint,
        vaultAuthority,
        stakingVault,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .signers([poolState])
      .rpc();

    // 添加奖励配置
    await program.methods
      .addReward(options?.rewardRate ?? rewardRate)
      .accounts({
        admin: admin.publicKey,
        poolState: poolState.publicKey,
        rewardMint,
        vaultAuthority,
        rewardVault,
        rewardConfig,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .rpc();

    // 充值奖励金库
    if ((options?.rewardFunding ?? 10_000_000_000) > 0) {
      await program.methods
        .fundRewardVault(new anchor.BN(options?.rewardFunding ?? 10_000_000_000))
        .accounts({
          funder: admin.publicKey,
          poolState: poolState.publicKey,
          rewardConfig,
          funderRewardTokenAccount: adminRewardAta,
          rewardVault,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc();
      // 新增正释放奖励时先进入耗尽状态；充值后必须由管理员显式恢复。
      if (!(options?.rewardRate ?? rewardRate).isZero()) {
        await program.methods
          .unpause()
          .accounts({ admin: admin.publicKey, poolState: poolState.publicKey })
          .remainingAccounts([{ pubkey: rewardConfig, isWritable: true, isSigner: false }])
          .rpc();
      }
    }

    const userStake = findUserStake(poolState.publicKey, user.publicKey);
    const secondUserStake = findUserStake(poolState.publicKey, secondUser.publicKey);
    const userRewardEntry = findUserReward(user.publicKey, rewardConfig);
    const secondUserRewardEntry = findUserReward(secondUser.publicKey, rewardConfig);

    return {
      poolState,
      user,
      secondUser,
      stakingMint,
      rewardMint,
      wrongMint,
      vaultAuthority,
      stakingVault,
      rewardVault,
      rewardConfig,
      userStakingAta,
      userRewardAta,
      secondUserStakingAta,
      secondUserRewardAta,
      adminRewardAta,
      wrongUserStakingAta,
      userStake,
      secondUserStake,
      userRewardEntry,
      secondUserRewardEntry,
    };
  }

  async function initUserReward(
    ctx: Awaited<ReturnType<typeof setupPool>>,
    signer: Keypair,
    rewardConfig: PublicKey,
  ) {
    const userRewardEntry = findUserReward(signer.publicKey, rewardConfig);
    await program.methods
        .initUserReward()
        .accounts({
          user: signer.publicKey,
          poolState: ctx.poolState.publicKey,
          rewardConfig,
          userRewardEntry,
          systemProgram: SystemProgram.programId,
        })
        .remainingAccounts([{ pubkey: findUserStake(ctx.poolState.publicKey, signer.publicKey), isWritable: false, isSigner: false }])
        .signers([signer])
        .rpc();
  }

  async function stake(
    ctx: Awaited<ReturnType<typeof setupPool>>,
    amount = userStakeAmount,
    signer = ctx.user,
    userStake = ctx.userStake,
    userStakingAta = ctx.userStakingAta,
    rewardConfig = ctx.rewardConfig,
    userRewardEntry?: PublicKey,
  ) {
    // 确保 UserRewardEntry 已初始化
    const entry = userRewardEntry ?? findUserReward(signer.publicKey, rewardConfig);
    await initUserReward(ctx, signer, rewardConfig);

    await program.methods
      .stake(amount)
      .accounts({
        user: signer.publicKey,
        poolState: ctx.poolState.publicKey,
        stakingMint: ctx.stakingMint,
        vaultAuthority: ctx.vaultAuthority,
        userStakingTokenAccount: userStakingAta,
        stakingVault: ctx.stakingVault,
        userStake,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts([
        { pubkey: rewardConfig, isWritable: true, isSigner: false },
        { pubkey: entry, isWritable: true, isSigner: false },
      ])
      .signers([signer])
      .rpc();
  }

  async function claim(ctx: Awaited<ReturnType<typeof setupPool>>) {
    await program.methods
      .claimReward()
      .accounts({
        user: ctx.user.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake,
        rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.userRewardEntry,
        rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.userRewardAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([ctx.user])
      .rpc();
  }

  async function unstake(
    ctx: Awaited<ReturnType<typeof setupPool>>,
    amount = userStakeAmount,
    signer = ctx.user,
    userStake = ctx.userStake,
    userStakingAta = ctx.userStakingAta,
    rewardConfig = ctx.rewardConfig,
    userRewardEntry = findUserReward(signer.publicKey, rewardConfig),
  ) {
    await program.methods
      .unstake(amount)
      .accounts({
        user: signer.publicKey,
        poolState: ctx.poolState.publicKey,
        stakingMint: ctx.stakingMint,
        vaultAuthority: ctx.vaultAuthority,
        userStake,
        stakingVault: ctx.stakingVault,
        userStakingTokenAccount: userStakingAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([
        { pubkey: rewardConfig, isWritable: true, isSigner: false },
        { pubkey: userRewardEntry, isWritable: true, isSigner: false },
      ])
      .signers([signer])
      .rpc();
  }

  async function withdrawReward(ctx: Awaited<ReturnType<typeof setupPool>>, amount: anchor.BN) {
    await program.methods
      .withdrawReward(amount)
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        vaultAuthority: ctx.vaultAuthority,
        rewardConfig: ctx.rewardConfig,
        rewardVault: ctx.rewardVault,
        adminRewardTokenAccount: ctx.adminRewardAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  async function closePool(ctx: Awaited<ReturnType<typeof setupPool>>) {
    const adminStakingAta = getAssociatedTokenAddressSync(ctx.stakingMint, admin.publicKey);
    if (!await connection.getAccountInfo(adminStakingAta)) {
      await createAssociatedTokenAccount(connection, payer, ctx.stakingMint, admin.publicKey);
    }
    return (program.methods as any)
      .closePool()
      .accountsStrict({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        vaultAuthority: ctx.vaultAuthority,
        stakingVault: ctx.stakingVault,
        adminStakingTokenAccount: adminStakingAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();
  }

  async function removeRewardConfig(
    ctx: Awaited<ReturnType<typeof setupPool>>,
    rewardMint = ctx.rewardMint,
    rewardConfig = ctx.rewardConfig,
    rewardVault = ctx.rewardVault,
    adminRewardAta = ctx.adminRewardAta,
    otherConfigs: PublicKey[] = [],
  ) {
    return (program.methods as any).removeReward().accountsStrict({
      admin: admin.publicKey,
      poolState: ctx.poolState.publicKey,
      rewardMint,
      vaultAuthority: ctx.vaultAuthority,
      rewardVault,
      rewardConfig,
      adminRewardTokenAccount: adminRewardAta,
      tokenProgram: TOKEN_PROGRAM_ID,
    }).remainingAccounts(otherConfigs.map((pubkey) => ({ pubkey, isWritable: true, isSigner: false }))).rpc();
  }

  async function beginClose(ctx: Awaited<ReturnType<typeof setupPool>>, configs = [ctx.rewardConfig]) {
    await (program.methods as any).beginClose()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts(configs.map((pubkey) => ({ pubkey, isWritable: true, isSigner: false })))
      .rpc();
  }

  async function closeUserAccounts(ctx: Awaited<ReturnType<typeof setupPool>>) {
    await (program.methods as any).closeUserRewardEntry().accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
      userStake: ctx.userStake, rewardConfig: ctx.rewardConfig,
      userRewardEntry: ctx.userRewardEntry,
    }).signers([ctx.user]).rpc();
    await (program.methods as any).closeUserStake().accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey, userStake: ctx.userStake,
    }).signers([ctx.user]).rpc();
  }

  async function assertRewardLedger(rewardConfig: PublicKey, rewardVault: PublicKey) {
    const config = await program.account.rewardConfig.fetch(rewardConfig);
    const vault = await getAccount(connection, rewardVault);
    const free = BigInt(config.freeBudget.toString());
    const reserved = BigInt(config.reservedUnclaimed.toString());
    const emitted = BigInt(config.emittedTotal.toString());
    const paid = BigInt(config.paidTotal.toString());
    const forfeited = BigInt(config.forfeitedTotal.toString());
    const dust = BigInt(config.dustReclaimedTotal.toString());
    expect(free + reserved <= vault.amount).to.equal(true);
    expect(reserved >= BigInt(config.settledPendingTotal.toString())).to.equal(true);
    expect(emitted).to.equal(paid + reserved + forfeited + dust);
    return { config, vault };
  }

  async function assertSurplusEvent(
    signature: string,
    name: string,
    amount: bigint,
    destination: PublicKey,
  ) {
    const transaction = await connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    expect(transaction?.meta?.logMessages, "交易日志不可用").to.be.an("array");
    const events = [...new anchor.EventParser(program.programId, program.coder)
      .parseLogs(transaction!.meta!.logMessages ?? [])];
    // EventParser 与默认 coder 使用 program.idl 的 camelCase 事件名。
    const coderName = program.idl.events?.find((item) => item.name.toLowerCase() === name.toLowerCase())?.name;
    expect(coderName, `IDL 缺少 ${name}`).not.to.be.undefined;
    const event = events.find((item) => item.name === coderName);
    expect(event, `缺少 ${name}；已解析：${events.map((item) => item.name).join(", ")}`).not.to.be.undefined;
    expect(event!.data.amount.toString()).to.equal(amount.toString());
    expect(event!.data.destination.toBase58()).to.equal(destination.toBase58());
  }

  // ═══════════════════════════════════════════════════════════════════════
  //  基础功能测试
  // ═══════════════════════════════════════════════════════════════════════

  it("initializes a pool", async () => {
    const ctx = await setupPool();
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);

    expect(pool.admin.toBase58()).to.equal(admin.publicKey.toBase58());
    expect(pool.stakingMint.toBase58()).to.equal(ctx.stakingMint.toBase58());
    expect(pool.stakingVault.toBase58()).to.equal(ctx.stakingVault.toBase58());
    expect(pool.totalStaked.toNumber()).to.equal(0);
    expect(pool.paused).to.equal(false);
    expect(pool.rewardCount).to.equal(1);
    expect(pool.pendingAdmin.toBase58()).to.equal(PublicKey.default.toBase58());

    // 验证 RewardConfig
    const config: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(config.rewardMint.toBase58()).to.equal(ctx.rewardMint.toBase58());
    expect(config.rewardRatePerSecond.toNumber()).to.equal(1);
    expect(config.accRewardPerShare.toNumber()).to.equal(0);
  });

  it("stakes and stores the user stake state", async () => {
    const ctx = await setupPool();
    await stake(ctx);

    const userStake = await program.account.userStake.fetch(ctx.userStake);
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    const stakingVault = await getAccount(connection, ctx.stakingVault);

    expect(userStake.user.toBase58()).to.equal(ctx.user.publicKey.toBase58());
    expect(userStake.amount.toNumber()).to.equal(100_000_000);
    expect(pool.totalStaked.toNumber()).to.equal(100_000_000);
    expect(Number(stakingVault.amount)).to.equal(100_000_000);
  });

  it("claims rewards after time passes", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    await sleep(1_500);

    const before = await getAccount(connection, ctx.userRewardAta);
    await claim(ctx);
    const after = await getAccount(connection, ctx.userRewardAta);
    const entry = await program.account.userRewardEntry.fetch(ctx.userRewardEntry);

    expect(Number(after.amount - before.amount)).to.be.greaterThan(0);
    expect(entry.pendingReward.toNumber()).to.equal(0);
  });

  it("zero budget starts exhausted and rejects new stake or resume", async () => {
    const ctx = await setupPool({
      rewardFunding: 0,
      rewardRate: new anchor.BN(5),
    });
    await expectRejects(stake(ctx), "RewardsExhausted");
    await expectRejects(program.methods.unpause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc(), "InsufficientRewardBudget");
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.rewardsExhausted).to.equal(true);
    const config: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(config.freeBudget.toNumber()).to.equal(0);
    expect(config.reservedUnclaimed.toNumber()).to.equal(0);
    expect(config.emittedTotal.toNumber()).to.equal(0);
  });

  it("does not authorize direct vault transfers as emission budget", async () => {
    const ctx = await setupPool({ rewardFunding: 0, rewardRate: new anchor.BN(10) });
    await mintTo(connection, payer, ctx.rewardMint, ctx.adminRewardAta, admin, 100);
    await transfer(connection, payer, ctx.adminRewardAta, ctx.rewardVault, admin, 100);
    await expectRejects(stake(ctx), "RewardsExhausted");
    const config: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const vault = await getAccount(connection, ctx.rewardVault);
    expect(config.freeBudget.toNumber()).to.equal(0);
    expect(config.reservedUnclaimed.toNumber()).to.equal(0);
    expect(Number(vault.amount)).to.equal(100);
  });

  it("unstakes successfully", async () => {
    const ctx = await setupPool();
    await stake(ctx);

    const before = await getAccount(connection, ctx.userStakingAta);
    await unstake(ctx, new anchor.BN(40_000_000));
    const after = await getAccount(connection, ctx.userStakingAta);
    const userStake = await program.account.userStake.fetch(ctx.userStake);
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);

    expect(Number(after.amount - before.amount)).to.equal(40_000_000);
    expect(userStake.amount.toNumber()).to.equal(60_000_000);
    expect(pool.totalStaked.toNumber()).to.equal(60_000_000);
  });

  it("cannot unstake more than the staked balance", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    await expectRejects(unstake(ctx, new anchor.BN(101_000_000)), "UnstakeAmountExceedsBalance");
  });

  it("blocks non-admin reward rate updates", async () => {
    const ctx = await setupPool();

    await expectRejects(
      program.methods
        .updateRewardRate(new anchor.BN(10))
        .accounts({
          admin: ctx.user.publicKey,
          poolState: ctx.poolState.publicKey,
          rewardConfig: ctx.rewardConfig,
        })
        .signers([ctx.user])
        .rpc(),
      "Unauthorized",
    );
  });

  it("lets admin pause, blocks stake, but preserves claim and safe unstake", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(100) });
    await stake(ctx);
    await sleep(1_500);

    await program.methods
      .pause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();

    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.paused).to.equal(true);

    await expectRejects(stake(ctx, new anchor.BN(1_000_000)), "PoolPaused");
    await claim(ctx);
    await unstake(ctx, new anchor.BN(1_000_000));
    const after = await program.account.userStake.fetch(ctx.userStake);
    expect(after.amount.toNumber()).to.equal(99_000_000);
  });

  it("unpauses and restores core operations", async () => {
    const ctx = await setupPool();
    await stake(ctx);

    await program.methods
      .pause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();
    await program.methods
      .unpause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();

    await stake(ctx, new anchor.BN(1_000_000));
    await unstake(ctx, new anchor.BN(1_000_000));

    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.paused).to.equal(false);
  });

  it("freezes at budget exhaustion, preserves claim, and resumes without backfill", async () => {
    const ctx = await setupPool({ rewardFunding: 5, rewardRate: new anchor.BN(5), minStakeDuration: 1000 });
    await stake(ctx);
    await sleep(1_500);

    // 未到锁仓期，但耗尽后的普通赎回保留历史 Pending，不走 forfeiture。
    await unstake(ctx);
    let pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    let config = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const entry = await program.account.userRewardEntry.fetch(ctx.userRewardEntry);
    expect(pool.rewardsExhausted).to.equal(true);
    expect(pool.totalStaked.toNumber()).to.equal(0);
    expect(config.freeBudget.toNumber()).to.equal(0);
    expect(config.reservedUnclaimed.toNumber()).to.equal(5);
    expect(entry.pendingReward.toNumber()).to.equal(5);
    await claim(ctx);
    expect((await getAccount(connection, ctx.userRewardAta)).amount).to.equal(5n);

    await mintTo(connection, payer, ctx.rewardMint, ctx.adminRewardAta, admin, 20);
    await program.methods.fundRewardVault(new anchor.BN(20))
      .accounts({
        funder: admin.publicKey, poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig, funderRewardTokenAccount: ctx.adminRewardAta,
        rewardVault: ctx.rewardVault, tokenProgram: TOKEN_PROGRAM_ID,
      }).rpc();
    pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.rewardsExhausted).to.equal(true);
    await sleep(1_200);
    config = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(config.emittedTotal.toNumber()).to.equal(5);
    await program.methods.unpause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();
    pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    config = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(pool.rewardsExhausted).to.equal(false);
    expect(config.emittedTotal.toNumber()).to.equal(5);
    await expectRejects(program.methods.unpause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc(), "AlreadyActive");
  });

  it("rejects duplicate pause and non-admin resume", async () => {
    const ctx = await setupPool();
    const metas = [{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }];
    await program.methods.pause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts(metas).rpc();
    await expectRejects(program.methods.pause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts(metas).rpc(), "AlreadyPaused");
    await expectRejects(program.methods.unpause()
      .accounts({ admin: ctx.user.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts(metas).signers([ctx.user]).rpc(), "Unauthorized");
    await program.methods.unpause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts(metas).rpc();
  });

  it("pause then fund stays paused; resume restarts only from the new timestamp", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(10), rewardFunding: 1_000 });
    await stake(ctx);
    const metas = [{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }];
    await sleep(1_200);
    await program.methods.pause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts(metas).rpc();
    const atPause = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const emitted = atPause.emittedTotal.toString();
    const index = atPause.accRewardPerShare.toString();
    await mintTo(connection, payer, ctx.rewardMint, ctx.adminRewardAta, admin, 100);
    await program.methods.fundRewardVault(new anchor.BN(100))
      .accounts({
        funder: admin.publicKey, poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig, funderRewardTokenAccount: ctx.adminRewardAta,
        rewardVault: ctx.rewardVault, tokenProgram: TOKEN_PROGRAM_ID,
      }).rpc();
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).paused).to.equal(true);
    await sleep(1_500);
    const stopped = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(stopped.emittedTotal.toString()).to.equal(emitted);
    expect(stopped.accRewardPerShare.toString()).to.equal(index);
    await program.methods.unpause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts(metas).rpc();
    const resumed = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(resumed.emittedTotal.toString()).to.equal(emitted);
    expect(resumed.lastRewardTime.toNumber()).to.be.greaterThanOrEqual(atPause.lastRewardTime.toNumber());
    await sleep(1_200);
    await claim(ctx);
    const after = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    expect(after.config.emittedTotal.toNumber()).to.be.greaterThan(Number(emitted));
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).paused).to.equal(false);
  });

  it("two users claim in reverse order after exhaustion without spending each other's reserve", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 900 });
    await stake(ctx, new anchor.BN(100_000_000));
    await stake(ctx, new anchor.BN(200_000_000), ctx.secondUser,
      ctx.secondUserStake, ctx.secondUserStakingAta);
    await program.methods.updateRewardRate(new anchor.BN(300))
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig }).rpc();
    const started = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    await sleep(3_500);
    await unstake(ctx, new anchor.BN(1)); // 成功交易触发懒结算与耗尽状态落链。
    const exhausted = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(exhausted.rewardsExhausted).to.equal(true);
    expect(exhausted.exhaustedAt.toNumber()).to.equal(started.lastRewardTime.toNumber() + 3);
    expect((await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault)).config.emittedTotal.toNumber()).to.equal(900);

    await program.methods.claimReward()
      .accounts({
        user: ctx.secondUser.publicKey, poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint, vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.secondUserStake, rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.secondUserRewardEntry, rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.secondUserRewardAta, tokenProgram: TOKEN_PROGRAM_ID,
      }).signers([ctx.secondUser]).rpc();
    const firstPayment = (await getAccount(connection, ctx.secondUserRewardAta)).amount;
    await claim(ctx);
    const secondPayment = (await getAccount(connection, ctx.userRewardAta)).amount;
    expect(firstPayment > 0n && secondPayment > 0n).to.equal(true);
    expect(firstPayment + secondPayment <= 900n).to.equal(true);
    await expectRejects(claim(ctx), "NoRewardsToClaim");
    const final = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    expect(BigInt(final.config.paidTotal.toString())).to.equal(firstPayment + secondPayment);
    expect(final.config.freeBudget.toNumber()).to.equal(0);
  });

  it("handles multiple users staking, claiming, and unstaking", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(1000) });
    await stake(ctx);
    await stake(
      ctx,
      new anchor.BN(200_000_000),
      ctx.secondUser,
      ctx.secondUserStake,
      ctx.secondUserStakingAta,
    );

    await sleep(3_000);

    await claim(ctx);
    await program.methods
      .claimReward()
      .accounts({
        user: ctx.secondUser.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.secondUserStake,
        rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.secondUserRewardEntry,
        rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.secondUserRewardAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([ctx.secondUser])
      .rpc();

    await unstake(ctx, new anchor.BN(100_000_000));
    await program.methods
      .unstake(new anchor.BN(50_000_000))
      .accounts({
        user: ctx.secondUser.publicKey,
        poolState: ctx.poolState.publicKey,
        stakingMint: ctx.stakingMint,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.secondUserStake,
        stakingVault: ctx.stakingVault,
        userStakingTokenAccount: ctx.secondUserStakingAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([
        { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
        { pubkey: ctx.secondUserRewardEntry, isWritable: true, isSigner: false },
      ])
      .signers([ctx.secondUser])
      .rpc();

    const first = await program.account.userStake.fetch(ctx.userStake);
    const second = await program.account.userStake.fetch(ctx.secondUserStake);
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    const firstReward = await getAccount(connection, ctx.userRewardAta);
    const secondReward = await getAccount(connection, ctx.secondUserRewardAta);

    expect(first.amount.toNumber()).to.equal(0);
    expect(second.amount.toNumber()).to.equal(150_000_000);
    expect(pool.totalStaked.toNumber()).to.equal(150_000_000);
    expect(Number(firstReward.amount)).to.be.greaterThan(0);
    expect(Number(secondReward.amount)).to.be.greaterThan(0);
  });

  it("rejects token accounts with the wrong mint", async () => {
    const ctx = await setupPool();
    await expectRejects(
      stake(ctx, new anchor.BN(1_000_000), ctx.user, ctx.userStake, ctx.wrongUserStakingAta),
      "InvalidStakingMint",
    );
  });

  // ═══════════════════════════════════════════════════════════════════════
  //  多奖励 token 测试
  // ═══════════════════════════════════════════════════════════════════════

  it("supports multiple reward tokens", async () => {
    const ctx = await setupPool();

    // 创建第二种奖励 token
    const rewardMint2 = await createMint(connection, payer, admin.publicKey, null, 6);
    const rewardVault2 = getAssociatedTokenAddressSync(rewardMint2, ctx.vaultAuthority, true);
    const rewardConfig2 = findRewardConfig(ctx.poolState.publicKey, rewardMint2);
    const adminRewardAta2 = await createAssociatedTokenAccount(
      connection,
      payer,
      rewardMint2,
      admin.publicKey,
    );
    const userRewardAta2 = await createAssociatedTokenAccount(
      connection,
      payer,
      rewardMint2,
      ctx.user.publicKey,
    );

    await mintTo(connection, payer, rewardMint2, adminRewardAta2, admin, 10_000_000_000);

    // 添加第二种奖励
    await program.methods
      .addReward(new anchor.BN(2))
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: rewardMint2,
        vaultAuthority: ctx.vaultAuthority,
        rewardVault: rewardVault2,
        rewardConfig: rewardConfig2,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();

    // 充值第二种奖励
    await program.methods
      .fundRewardVault(new anchor.BN(5_000_000_000))
      .accounts({
        funder: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardConfig: rewardConfig2,
        funderRewardTokenAccount: adminRewardAta2,
        rewardVault: rewardVault2,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();
    await program.methods.unpause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([
        { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
        { pubkey: rewardConfig2, isWritable: true, isSigner: false },
      ])
      .rpc();

    const userRewardEntry2 = findUserReward(ctx.user.publicKey, rewardConfig2);

    // 初始化两种奖励的 UserRewardEntry（必须在 stake 前调用）
    await program.methods
      .initUserReward()
      .accounts({
        user: ctx.user.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.userRewardEntry,
        systemProgram: SystemProgram.programId,
      })
      .signers([ctx.user])
      .rpc();

    await program.methods
      .initUserReward()
      .accounts({
        user: ctx.user.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardConfig: rewardConfig2,
        userRewardEntry: userRewardEntry2,
        systemProgram: SystemProgram.programId,
      })
      .signers([ctx.user])
      .rpc();

    // 质押时传入两种奖励的 remaining_accounts
    await program.methods
      .stake(userStakeAmount)
      .accounts({
        user: ctx.user.publicKey,
        poolState: ctx.poolState.publicKey,
        stakingMint: ctx.stakingMint,
        vaultAuthority: ctx.vaultAuthority,
        userStakingTokenAccount: ctx.userStakingAta,
        stakingVault: ctx.stakingVault,
        userStake: ctx.userStake,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts([
        { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
        { pubkey: ctx.userRewardEntry, isWritable: true, isSigner: false },
        { pubkey: rewardConfig2, isWritable: true, isSigner: false },
        { pubkey: userRewardEntry2, isWritable: true, isSigner: false },
      ])
      .signers([ctx.user])
      .rpc();

    await sleep(1_500);

    // 领取第一种奖励
    await program.methods.claimReward()
      .accounts({
        user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint, vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake, rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.userRewardEntry, rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.userRewardAta, tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([{ pubkey: rewardConfig2, isWritable: true, isSigner: false }])
      .signers([ctx.user]).rpc();

    // 领取第二种奖励
    await program.methods
      .claimReward()
      .accounts({
        user: ctx.user.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: rewardMint2,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake,
        rewardConfig: rewardConfig2,
        userRewardEntry: userRewardEntry2,
        rewardVault: rewardVault2,
        userRewardTokenAccount: userRewardAta2,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .signers([ctx.user])
      .rpc();

    const reward1 = await getAccount(connection, ctx.userRewardAta);
    const reward2 = await getAccount(connection, userRewardAta2);

    expect(Number(reward1.amount)).to.be.greaterThan(0);
    expect(Number(reward2.amount)).to.be.greaterThan(0);

    // 验证池子 reward_count
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.rewardCount).to.equal(2);
    await beginClose(ctx, [ctx.rewardConfig, rewardConfig2]);
    const firstAtClose = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    const secondAtClose = await assertRewardLedger(rewardConfig2, rewardVault2);
    await sleep(1_200);
    await program.methods.unstake(userStakeAmount).accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
      stakingMint: ctx.stakingMint, vaultAuthority: ctx.vaultAuthority,
      userStake: ctx.userStake, stakingVault: ctx.stakingVault,
      userStakingTokenAccount: ctx.userStakingAta, tokenProgram: TOKEN_PROGRAM_ID,
    }).remainingAccounts([
      { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
      { pubkey: ctx.userRewardEntry, isWritable: true, isSigner: false },
      { pubkey: rewardConfig2, isWritable: true, isSigner: false },
      { pubkey: userRewardEntry2, isWritable: true, isSigner: false },
    ]).signers([ctx.user]).rpc();
    const firstAfter = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    const secondAfter = await assertRewardLedger(rewardConfig2, rewardVault2);
    expect(firstAfter.config.emittedTotal.toString()).to.equal(firstAtClose.config.emittedTotal.toString());
    expect(secondAfter.config.emittedTotal.toString()).to.equal(secondAtClose.config.emittedTotal.toString());
  });

  it("two reward mints stop at the earliest funded boundary", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 20 });
    const rewardMint2 = await createMint(connection, payer, admin.publicKey, null, 6);
    const rewardVault2 = getAssociatedTokenAddressSync(rewardMint2, ctx.vaultAuthority, true);
    const rewardConfig2 = findRewardConfig(ctx.poolState.publicKey, rewardMint2);
    const adminAta2 = await createAssociatedTokenAccount(connection, payer, rewardMint2, admin.publicKey);
    const userAta2 = await createAssociatedTokenAccount(connection, payer, rewardMint2, ctx.user.publicKey);
    await mintTo(connection, payer, rewardMint2, adminAta2, admin, 100);
    const firstMeta = { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false };
    const secondMeta = { pubkey: rewardConfig2, isWritable: true, isSigner: false };

    await program.methods.addReward(new anchor.BN(0))
      .accounts({
        admin: admin.publicKey, poolState: ctx.poolState.publicKey,
        rewardMint: rewardMint2, vaultAuthority: ctx.vaultAuthority,
        rewardVault: rewardVault2, rewardConfig: rewardConfig2,
        tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId, rent: SYSVAR_RENT_PUBKEY,
      }).remainingAccounts([firstMeta]).rpc();
    await program.methods.fundRewardVault(new anchor.BN(100))
      .accounts({
        funder: admin.publicKey, poolState: ctx.poolState.publicKey,
        rewardConfig: rewardConfig2, funderRewardTokenAccount: adminAta2,
        rewardVault: rewardVault2, tokenProgram: TOKEN_PROGRAM_ID,
      }).remainingAccounts([firstMeta]).rpc();

    await initUserReward(ctx, ctx.user, ctx.rewardConfig);
    await initUserReward(ctx, ctx.user, rewardConfig2);
    const entry2 = findUserReward(ctx.user.publicKey, rewardConfig2);
    const pairs = [
      firstMeta, { pubkey: ctx.userRewardEntry, isWritable: true, isSigner: false },
      secondMeta, { pubkey: entry2, isWritable: true, isSigner: false },
    ];
    await program.methods.stake(new anchor.BN(100_000_000))
      .accounts({
        user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
        stakingMint: ctx.stakingMint, vaultAuthority: ctx.vaultAuthority,
        userStakingTokenAccount: ctx.userStakingAta, stakingVault: ctx.stakingVault,
        userStake: ctx.userStake, tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      }).remainingAccounts(pairs).signers([ctx.user]).rpc();
    await program.methods.updateRewardRate(new anchor.BN(3))
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey,
        rewardConfig: rewardConfig2 }).remainingAccounts([firstMeta]).rpc();
    await program.methods.updateRewardRate(new anchor.BN(10))
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig }).remainingAccounts([secondMeta]).rpc();
    const before1 = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const before2 = await program.account.rewardConfig.fetch(rewardConfig2);
    expect(before1.lastRewardTime.toString()).to.equal(before2.lastRewardTime.toString());
    await sleep(2_500);
    await program.methods.unstake(new anchor.BN(1))
      .accounts({
        user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
        stakingMint: ctx.stakingMint, vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake, stakingVault: ctx.stakingVault,
        userStakingTokenAccount: ctx.userStakingAta, tokenProgram: TOKEN_PROGRAM_ID,
      }).remainingAccounts(pairs).signers([ctx.user]).rpc();
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    const first = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    const second = await assertRewardLedger(rewardConfig2, rewardVault2);
    const boundary = before1.lastRewardTime.toNumber() + 2;
    expect(pool.rewardsExhausted).to.equal(true);
    expect(pool.exhaustedAt.toNumber()).to.equal(boundary);
    expect(first.config.lastRewardTime.toNumber()).to.equal(boundary);
    expect(second.config.lastRewardTime.toNumber()).to.equal(boundary);
    expect(first.config.emittedTotal.toNumber()).to.equal(20);
    expect(second.config.emittedTotal.toNumber() - before2.emittedTotal.toNumber()).to.equal(6);

    await program.methods.claimReward()
      .accounts({
        user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
        rewardMint: rewardMint2, vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake, rewardConfig: rewardConfig2,
        userRewardEntry: entry2, rewardVault: rewardVault2,
        userRewardTokenAccount: userAta2, tokenProgram: TOKEN_PROGRAM_ID,
      }).remainingAccounts([firstMeta]).signers([ctx.user]).rpc();
    await program.methods.claimReward()
      .accounts({
        user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint, vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake, rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.userRewardEntry, rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.userRewardAta, tokenProgram: TOKEN_PROGRAM_ID,
      }).remainingAccounts([secondMeta]).signers([ctx.user]).rpc();
    expect((await getAccount(connection, userAta2)).amount > 0n).to.equal(true);
    await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    await assertRewardLedger(rewardConfig2, rewardVault2);
  });

  it("admin can add and remove reward tokens", async () => {
    const ctx = await setupPool();

    const rewardMint2 = await createMint(connection, payer, admin.publicKey, null, 6);
    const rewardVault2 = getAssociatedTokenAddressSync(rewardMint2, ctx.vaultAuthority, true);
    const rewardConfig2 = findRewardConfig(ctx.poolState.publicKey, rewardMint2);

    // 添加第二种奖励
    await program.methods
      .addReward(new anchor.BN(5))
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: rewardMint2,
        vaultAuthority: ctx.vaultAuthority,
        rewardVault: rewardVault2,
        rewardConfig: rewardConfig2,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        rent: SYSVAR_RENT_PUBKEY,
      })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();

    let pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.rewardCount).to.equal(2);

    // 先将费率设为 0（remove_reward 要求）
    await program.methods
      .updateRewardRate(new anchor.BN(0))
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardConfig: rewardConfig2,
      })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();

    // 移除第二种奖励（金库为空）
    const adminRewardAta2 = await createAssociatedTokenAccount(connection, payer, rewardMint2, admin.publicKey);
    await (program.methods as any)
      .removeReward()
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: rewardMint2,
        vaultAuthority: ctx.vaultAuthority,
        rewardVault: rewardVault2,
        rewardConfig: rewardConfig2,
        adminRewardTokenAccount: adminRewardAta2,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();

    pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.rewardCount).to.equal(1);

    // RewardConfig 账户应该被关闭
    const configInfo = await connection.getAccountInfo(rewardConfig2);
    expect(configInfo).to.be.null;
  });

  it("cannot remove reward with non-empty vault", async () => {
    const ctx = await setupPool();

    // 尝试移除有余额的奖励配置
    await expectRejects(
      (program.methods as any)
        .removeReward()
        .accounts({
          admin: admin.publicKey,
          poolState: ctx.poolState.publicKey,
          rewardMint: ctx.rewardMint,
          vaultAuthority: ctx.vaultAuthority,
          rewardVault: ctx.rewardVault,
          rewardConfig: ctx.rewardConfig,
          adminRewardTokenAccount: ctx.adminRewardAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .rpc(),
      "RewardVaultNotEmpty",
    );
  });

  // ═══════════════════════════════════════════════════════════════════════
  //  管理员功能测试
  // ═══════════════════════════════════════════════════════════════════════

  it("enforces minimum stake duration (cooldown)", async () => {
    const ctx = await setupPool({ minStakeDuration: 3 });
    await stake(ctx);

    await expectRejects(unstake(ctx, new anchor.BN(50_000_000)), "CooldownNotMet");

    await sleep(3_500);
    await unstake(ctx, new anchor.BN(50_000_000));

    const userStake = await program.account.userStake.fetch(ctx.userStake);
    expect(userStake.amount.toNumber()).to.equal(50_000_000);
  });

  it("transfers admin via two-step process", async () => {
    const ctx = await setupPool();
    const newAdmin = Keypair.generate();
    await airdrop(newAdmin.publicKey);

    await expectRejects(
      program.methods
        .transferAdmin(newAdmin.publicKey)
        .accounts({ admin: ctx.user.publicKey, poolState: ctx.poolState.publicKey })
        .signers([ctx.user])
        .rpc(),
      "Unauthorized",
    );

    await program.methods
      .transferAdmin(newAdmin.publicKey)
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .rpc();

    let pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.pendingAdmin.toBase58()).to.equal(newAdmin.publicKey.toBase58());

    await expectRejects(
      program.methods
        .acceptAdmin()
        .accounts({ newAdmin: ctx.user.publicKey, poolState: ctx.poolState.publicKey })
        .signers([ctx.user])
        .rpc(),
      "Unauthorized",
    );

    await program.methods
      .acceptAdmin()
      .accounts({ newAdmin: newAdmin.publicKey, poolState: ctx.poolState.publicKey })
      .signers([newAdmin])
      .rpc();

    pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.admin.toBase58()).to.equal(newAdmin.publicKey.toBase58());
    expect(pool.pendingAdmin.toBase58()).to.equal(PublicKey.default.toBase58());

    await expectRejects(
      program.methods
        .pause()
        .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
        .rpc(),
      "Unauthorized",
    );

    await program.methods
      .pause()
      .accounts({ admin: newAdmin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .signers([newAdmin])
      .rpc();

    pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.paused).to.equal(true);
  });

  it("emergency withdraw forfeits rewards", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    await sleep(1_500);

    const vaultBefore = await getAccount(connection, ctx.stakingVault);
    await program.methods
      .emergencyWithdraw()
      .accounts({
        user: ctx.user.publicKey,
        poolState: ctx.poolState.publicKey,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake,
        stakingVault: ctx.stakingVault,
        userStakingTokenAccount: ctx.userStakingAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([
        { pubkey: ctx.rewardConfig, isSigner: false, isWritable: true },
        { pubkey: ctx.userRewardEntry, isSigner: false, isWritable: true },
      ])
      .signers([ctx.user])
      .rpc();

    const userStake = await program.account.userStake.fetch(ctx.userStake);
    const vaultAfter = await getAccount(connection, ctx.stakingVault);
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);

    expect(userStake.amount.toNumber()).to.equal(0);
    expect(pool.totalStaked.toNumber()).to.equal(0);
    expect(Number(vaultBefore.amount - vaultAfter.amount)).to.equal(100_000_000);
    const config: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(config.settledPendingTotal.toNumber()).to.equal(0);
    expect(config.reservedUnclaimed.toNumber()).to.equal(0);
    expect(config.emittedTotal.toNumber()).to.equal(
      config.forfeitedTotal.toNumber() + config.dustReclaimedTotal.toNumber(),
    );
  });

  it("closes pool only when conditions are met", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0) });

    await beginClose(ctx);
    await expectRejects(beginClose(ctx), "AlreadyClosing");
    await expectRejects(stake(ctx), "PoolClosing");
    // 清算中的已有仓位测试另见下方；这里验证无仓位时仍不能越过用户账户和奖励配置。
    await expectRejects(closePool(ctx), "PoolNotClosed");

    // 另建有用户仓位的池子，先质押再进入 Closing。
    const occupied = await setupPool({ rewardRate: new anchor.BN(0) });
    await stake(occupied);
    await beginClose(occupied);
    await expectRejects(closePool(occupied), "OutstandingUserAccounts");
    await unstake(occupied);
    await closeUserAccounts(occupied);
    const occupiedVault = await getAccount(connection, occupied.rewardVault);
    await withdrawReward(occupied, new anchor.BN(Number(occupiedVault.amount)));
    await (program.methods as any).removeReward().accounts({
      admin: admin.publicKey, poolState: occupied.poolState.publicKey,
      rewardMint: occupied.rewardMint, vaultAuthority: occupied.vaultAuthority,
      rewardVault: occupied.rewardVault, rewardConfig: occupied.rewardConfig,
      adminRewardTokenAccount: occupied.adminRewardAta,
      tokenProgram: TOKEN_PROGRAM_ID,
    }).rpc();
    await expectRejects((program.methods as any).closePool().accounts({
      admin: occupied.user.publicKey, poolState: occupied.poolState.publicKey,
      vaultAuthority: occupied.vaultAuthority, stakingVault: occupied.stakingVault,
      adminStakingTokenAccount: occupied.userStakingAta,
      tokenProgram: TOKEN_PROGRAM_ID,
    }).signers([occupied.user]).rpc(), "Unauthorized");
    await closePool(occupied);
    expect(await connection.getAccountInfo(occupied.poolState.publicKey)).to.be.null;
    expect(await connection.getAccountInfo(occupied.stakingVault)).to.be.null;
    expect(await connection.getAccountInfo(occupied.rewardVault)).to.be.null;
  });

  it("closing preserves earned rewards and permits locked principal exit", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(100), rewardFunding: 1_000_000 });
    await initUserReward(ctx, ctx.user, ctx.rewardConfig);
    await (program.methods as any).stakeWithLock(new anchor.BN(100_000_000), new anchor.BN(15_552_000)).accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
      stakingMint: ctx.stakingMint, vaultAuthority: ctx.vaultAuthority,
      userStakingTokenAccount: ctx.userStakingAta, stakingVault: ctx.stakingVault,
      userStake: ctx.userStake, tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    }).remainingAccounts([
      { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
      { pubkey: ctx.userRewardEntry, isWritable: true, isSigner: false },
    ]).signers([ctx.user]).rpc();
    await sleep(1_200);
    await beginClose(ctx);
    const before = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    await expectRejects(program.methods.fundRewardVault(new anchor.BN(1)).accounts({
      funder: admin.publicKey, poolState: ctx.poolState.publicKey,
      rewardConfig: ctx.rewardConfig, funderRewardTokenAccount: ctx.adminRewardAta,
      rewardVault: ctx.rewardVault, tokenProgram: TOKEN_PROGRAM_ID,
    }).rpc(), "PoolClosing");
    await expectRejects(program.methods.unpause().accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }]).rpc(), "PoolClosing");
    await sleep(1_200);
    await unstake(ctx);
    const after = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    expect(after.config.emittedTotal.toString()).to.equal(before.config.emittedTotal.toString());
    await expectRejects((program.methods as any).closeUserRewardEntry().accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
      userStake: ctx.userStake, rewardConfig: ctx.rewardConfig,
      userRewardEntry: ctx.userRewardEntry,
    }).signers([ctx.user]).rpc(), "UnsettledUserAccount");
    await expectRejects(withdrawReward(ctx, new anchor.BN(after.config.freeBudget.toString()).addn(1)), "InsufficientRewardVaultBalance");
    await claim(ctx);
    await expectRejects(claim(ctx), "NoRewardsToClaim");
    await closeUserAccounts(ctx);
    expect(await connection.getAccountInfo(ctx.userStake)).to.be.null;
  });

  it("settles a reward added after two existing stakes when both entries are first created in Closing", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(100), rewardFunding: 1_000_000 });
    await stake(ctx);
    await stake(ctx, userStakeAmount, ctx.secondUser, ctx.secondUserStake, ctx.secondUserStakingAta,
      ctx.rewardConfig, ctx.secondUserRewardEntry);
    const initialPool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(initialPool.openUserStakes).to.equal(2);
    await waitForChainSecond(connection, provider, BigInt((await program.account.rewardConfig.fetch(ctx.rewardConfig)).lastRewardTime.toString()));

    const mintC = await createMint(connection, payer, admin.publicKey, null, 6);
    const vaultC = getAssociatedTokenAddressSync(mintC, ctx.vaultAuthority, true);
    const configC = findRewardConfig(ctx.poolState.publicKey, mintC);
    const adminAtaC = await createAssociatedTokenAccount(connection, payer, mintC, admin.publicKey);
    const userAtaC = await createAssociatedTokenAccount(connection, payer, mintC, ctx.user.publicKey);
    const secondUserAtaC = await createAssociatedTokenAccount(connection, payer, mintC, ctx.secondUser.publicKey);
    await mintTo(connection, payer, mintC, adminAtaC, admin, 1_000_000);
    await program.methods.addReward(new anchor.BN(1_000)).accounts({
      admin: admin.publicKey, poolState: ctx.poolState.publicKey, rewardMint: mintC,
      vaultAuthority: ctx.vaultAuthority, rewardVault: vaultC, rewardConfig: configC,
      tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId, rent: SYSVAR_RENT_PUBKEY,
    }).remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }]).rpc();
    const atAdd = await program.account.rewardConfig.fetch(configC);
    expect(atAdd.accRewardPerShare.toString()).to.equal("0");
    expect(atAdd.emittedTotal.toString()).to.equal("0");
    await program.methods.fundRewardVault(new anchor.BN(1_000_000)).accounts({
      funder: admin.publicKey, poolState: ctx.poolState.publicKey, rewardConfig: configC,
      funderRewardTokenAccount: adminAtaC, rewardVault: vaultC, tokenProgram: TOKEN_PROGRAM_ID,
    }).remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }]).rpc();
    await program.methods.unpause().accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([ctx.rewardConfig, configC].map((pubkey) => ({ pubkey, isWritable: true, isSigner: false }))).rpc();
    const entryA = findUserReward(ctx.user.publicKey, configC);
    const entryB = findUserReward(ctx.secondUser.publicKey, configC);
    expect(await connection.getAccountInfo(entryA)).to.be.null;
    expect(await connection.getAccountInfo(entryB)).to.be.null;
    await waitForChainSecond(connection, provider, BigInt((await program.account.rewardConfig.fetch(configC)).lastRewardTime.toString()));
    await beginClose(ctx, [ctx.rewardConfig, configC]);
    const frozenC = await assertRewardLedger(configC, vaultC);
    expect(BigInt(frozenC.config.emittedTotal.toString()) > 0n).to.equal(true);
    expect(frozenC.config.settledPendingTotal.toNumber()).to.equal(0);
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).openRewardEntries).to.equal(2);
    await expectRejects(program.methods.unstake(userStakeAmount).accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey, stakingMint: ctx.stakingMint,
      vaultAuthority: ctx.vaultAuthority, userStake: ctx.userStake, stakingVault: ctx.stakingVault,
      userStakingTokenAccount: ctx.userStakingAta, tokenProgram: TOKEN_PROGRAM_ID,
    }).remainingAccounts([
      { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
      { pubkey: ctx.userRewardEntry, isWritable: true, isSigner: false },
      { pubkey: configC, isWritable: true, isSigner: false },
      { pubkey: entryA, isWritable: true, isSigner: false },
    ]).signers([ctx.user]).rpc(), "InvalidUserRewardEntry");

    const stranger = Keypair.generate();
    await airdrop(stranger.publicKey);
    const strangerEntry = findUserReward(stranger.publicKey, configC);
    await expectRejects(program.methods.initUserReward().accounts({
      user: stranger.publicKey, poolState: ctx.poolState.publicKey, rewardConfig: configC,
      userRewardEntry: strangerEntry, systemProgram: SystemProgram.programId,
    }).remainingAccounts([{ pubkey: findUserStake(ctx.poolState.publicKey, stranger.publicKey), isWritable: false, isSigner: false }])
      .signers([stranger]).rpc(), "InvalidUserStake");
    expect(await connection.getAccountInfo(strangerEntry)).to.be.null;
    await expectRejects(program.methods.initUserReward().accounts({
      user: ctx.secondUser.publicKey, poolState: ctx.poolState.publicKey, rewardConfig: configC,
      userRewardEntry: entryB, systemProgram: SystemProgram.programId,
    }).remainingAccounts([{ pubkey: ctx.userStake, isWritable: false, isSigner: false }])
      .signers([ctx.secondUser]).rpc(), "InvalidUserStake");

    for (const [signer, entry, userStake] of [
      [ctx.user, entryA, ctx.userStake], [ctx.secondUser, entryB, ctx.secondUserStake],
    ] as const) {
      await program.methods.initUserReward().accounts({
        user: signer.publicKey, poolState: ctx.poolState.publicKey, rewardConfig: configC,
        userRewardEntry: entry, systemProgram: SystemProgram.programId,
      }).remainingAccounts([{ pubkey: userStake, isWritable: false, isSigner: false }]).signers([signer]).rpc();
      const created = await program.account.userRewardEntry.fetch(entry);
      expect(created.rewardDebt.toString()).to.equal("0");
      expect(created.pendingReward.toString()).to.equal("0");
    }
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).openRewardEntries).to.equal(4);

    const claimFor = async (signer: Keypair, userStake: PublicKey, mint: PublicKey,
      config: PublicKey, entry: PublicKey, vault: PublicKey, ata: PublicKey, other: PublicKey) =>
      program.methods.claimReward().accounts({
        user: signer.publicKey, poolState: ctx.poolState.publicKey, rewardMint: mint,
        vaultAuthority: ctx.vaultAuthority, userStake, rewardConfig: config,
        userRewardEntry: entry, rewardVault: vault, userRewardTokenAccount: ata,
        tokenProgram: TOKEN_PROGRAM_ID,
      }).remainingAccounts([{ pubkey: other, isWritable: true, isSigner: false }]).signers([signer]).rpc();
    await claimFor(ctx.user, ctx.userStake, ctx.rewardMint, ctx.rewardConfig,
      ctx.userRewardEntry, ctx.rewardVault, ctx.userRewardAta, configC);
    await claimFor(ctx.secondUser, ctx.secondUserStake, ctx.rewardMint, ctx.rewardConfig,
      ctx.secondUserRewardEntry, ctx.rewardVault, ctx.secondUserRewardAta, configC);
    expect((await getAccount(connection, ctx.userRewardAta)).amount > 0n).to.equal(true);
    expect((await getAccount(connection, ctx.secondUserRewardAta)).amount > 0n).to.equal(true);
    await expectRejects(claimFor(ctx.secondUser, ctx.userStake, mintC, configC, entryA,
      vaultC, secondUserAtaC, ctx.rewardConfig), "ConstraintSeeds");
    await expectRejects((program.methods as any).closeUserRewardEntry().accounts({
      user: ctx.secondUser.publicKey, poolState: ctx.poolState.publicKey,
      userStake: ctx.userStake, rewardConfig: configC, userRewardEntry: entryA,
    }).signers([ctx.secondUser]).rpc(), "ConstraintSeeds");
    const cShares = BigInt(userStakeAmount.toString());
    const expectedC = cShares * BigInt(frozenC.config.accRewardPerShare.toString()) / 1_000_000_000_000n;
    await claimFor(ctx.user, ctx.userStake, mintC, configC, entryA, vaultC, userAtaC, ctx.rewardConfig);
    const afterA = await assertRewardLedger(configC, vaultC);
    expect((await getAccount(connection, userAtaC)).amount).to.equal(expectedC);
    expect(BigInt(afterA.config.reservedUnclaimed.toString()) >= expectedC).to.equal(true);
    await claimFor(ctx.secondUser, ctx.secondUserStake, mintC, configC, entryB, vaultC,
      secondUserAtaC, ctx.rewardConfig);
    expect((await getAccount(connection, secondUserAtaC)).amount).to.equal(expectedC);
    await expectRejects(claimFor(ctx.user, ctx.userStake, mintC, configC, entryA, vaultC,
      userAtaC, ctx.rewardConfig), "NoRewardsToClaim");
    const paidC = await assertRewardLedger(configC, vaultC);
    expect(BigInt(paidC.config.paidTotal.toString())).to.equal(expectedC * 2n);
    expect(paidC.config.emittedTotal.toString()).to.equal(frozenC.config.emittedTotal.toString());
    expect((await program.account.userRewardEntry.fetch(entryA)).pendingReward.toString()).to.equal("0");
    expect((await program.account.userRewardEntry.fetch(entryB)).pendingReward.toString()).to.equal("0");

    for (const [signer, userStake, ata, bEntry, cEntry] of [
      [ctx.user, ctx.userStake, ctx.userStakingAta, ctx.userRewardEntry, entryA],
      [ctx.secondUser, ctx.secondUserStake, ctx.secondUserStakingAta, ctx.secondUserRewardEntry, entryB],
    ] as const) {
      await program.methods.unstake(userStakeAmount).accounts({
        user: signer.publicKey, poolState: ctx.poolState.publicKey, stakingMint: ctx.stakingMint,
        vaultAuthority: ctx.vaultAuthority, userStake, stakingVault: ctx.stakingVault,
        userStakingTokenAccount: ata, tokenProgram: TOKEN_PROGRAM_ID,
      }).remainingAccounts([
        { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
        { pubkey: bEntry, isWritable: true, isSigner: false },
        { pubkey: configC, isWritable: true, isSigner: false },
        { pubkey: cEntry, isWritable: true, isSigner: false },
      ]).signers([signer]).rpc();
      expect((await program.account.userStake.fetch(userStake)).amount.toNumber()).to.equal(0);
      expect((await program.account.userRewardEntry.fetch(cEntry)).rewardDebt.toString()).to.equal("0");
      expect((await getAccount(connection, ata)).amount).to.equal(1_000_000_000n);
      for (const [config, entry] of [[ctx.rewardConfig, bEntry], [configC, cEntry]]) {
        await (program.methods as any).closeUserRewardEntry().accounts({
          user: signer.publicKey, poolState: ctx.poolState.publicKey, userStake,
          rewardConfig: config, userRewardEntry: entry,
        }).signers([signer]).rpc();
      }
    }
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).openRewardEntries).to.equal(0);
    for (const [signer, userStake] of [[ctx.user, ctx.userStake], [ctx.secondUser, ctx.secondUserStake]] as const) {
      await (program.methods as any).closeUserStake().accounts({
        user: signer.publicKey, poolState: ctx.poolState.publicKey, userStake,
      }).signers([signer]).rpc();
    }
    const cleared = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(cleared.openUserStakes).to.equal(0);
    expect(cleared.totalStaked.toNumber()).to.equal(0);
    expect(cleared.totalBoostedShares.toNumber()).to.equal(0);
    for (const [config, vault, adminAta, other] of [
      [ctx.rewardConfig, ctx.rewardVault, ctx.adminRewardAta, configC],
      [configC, vaultC, adminAtaC, ctx.rewardConfig],
    ] as const) {
      const free = (await assertRewardLedger(config, vault)).config.freeBudget;
      if (!free.isZero()) {
        await program.methods.withdrawReward(free).accounts({
          admin: admin.publicKey, poolState: ctx.poolState.publicKey, vaultAuthority: ctx.vaultAuthority,
          rewardConfig: config, rewardVault: vault, adminRewardTokenAccount: adminAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        }).remainingAccounts([{ pubkey: other, isWritable: true, isSigner: false }]).rpc();
      }
    }
    await removeRewardConfig(ctx, mintC, configC, vaultC, adminAtaC, [ctx.rewardConfig]);
    await removeRewardConfig(ctx);
    await closePool(ctx);
    expect(await connection.getAccountInfo(ctx.poolState.publicKey)).to.be.null;
    expect(await connection.getAccountInfo(vaultC)).to.be.null;
  });

  it("can close a missing late reward entry with no earned reward", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    await stake(ctx);
    const mintC = await createMint(connection, payer, admin.publicKey, null, 6);
    const vaultC = getAssociatedTokenAddressSync(mintC, ctx.vaultAuthority, true);
    const configC = findRewardConfig(ctx.poolState.publicKey, mintC);
    const entryC = findUserReward(ctx.user.publicKey, configC);
    const adminAtaC = await createAssociatedTokenAccount(connection, payer, mintC, admin.publicKey);
    await program.methods.addReward(new anchor.BN(0)).accounts({
      admin: admin.publicKey, poolState: ctx.poolState.publicKey, rewardMint: mintC,
      vaultAuthority: ctx.vaultAuthority, rewardVault: vaultC, rewardConfig: configC,
      tokenProgram: TOKEN_PROGRAM_ID, associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId, rent: SYSVAR_RENT_PUBKEY,
    }).remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }]).rpc();
    await beginClose(ctx, [ctx.rewardConfig, configC]);
    await program.methods.initUserReward().accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey, rewardConfig: configC,
      userRewardEntry: entryC, systemProgram: SystemProgram.programId,
    }).remainingAccounts([{ pubkey: ctx.userStake, isWritable: false, isSigner: false }])
      .signers([ctx.user]).rpc();
    expect((await program.account.userRewardEntry.fetch(entryC)).rewardDebt.toString()).to.equal("0");
    await program.methods.unstake(userStakeAmount).accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey, stakingMint: ctx.stakingMint,
      vaultAuthority: ctx.vaultAuthority, userStake: ctx.userStake, stakingVault: ctx.stakingVault,
      userStakingTokenAccount: ctx.userStakingAta, tokenProgram: TOKEN_PROGRAM_ID,
    }).remainingAccounts([
      { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
      { pubkey: ctx.userRewardEntry, isWritable: true, isSigner: false },
      { pubkey: configC, isWritable: true, isSigner: false },
      { pubkey: entryC, isWritable: true, isSigner: false },
    ]).signers([ctx.user]).rpc();
    expect((await program.account.userRewardEntry.fetch(entryC)).pendingReward.toString()).to.equal("0");
    expect((await assertRewardLedger(configC, vaultC)).config.reservedUnclaimed.toString()).to.equal("0");
    for (const [config, entry] of [[ctx.rewardConfig, ctx.userRewardEntry], [configC, entryC]]) {
      await (program.methods as any).closeUserRewardEntry().accounts({
        user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
        userStake: ctx.userStake, rewardConfig: config, userRewardEntry: entry,
      }).signers([ctx.user]).rpc();
    }
    await (program.methods as any).closeUserStake().accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey, userStake: ctx.userStake,
    }).signers([ctx.user]).rpc();
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).openRewardEntries).to.equal(0);
    await removeRewardConfig(ctx, mintC, configC, vaultC, adminAtaC, [ctx.rewardConfig]);
    await removeRewardConfig(ctx);
    await closePool(ctx);
    expect(await connection.getAccountInfo(ctx.poolState.publicKey)).to.be.null;
  });

  it("rejects non-admin begin close", async () => {
    const ctx = await setupPool();
    await expectRejects((program.methods as any).beginClose().accounts({
      admin: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
    }).remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .signers([ctx.user]).rpc(), "Unauthorized");
  });

  it("closes an entry created before any stake without requiring a phantom UserStake", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    await initUserReward(ctx, ctx.user, ctx.rewardConfig);
    await beginClose(ctx);
    await (program.methods as any).closeUserRewardEntry().accounts({
      user: ctx.user.publicKey, poolState: ctx.poolState.publicKey,
      userStake: ctx.userStake, rewardConfig: ctx.rewardConfig,
      userRewardEntry: ctx.userRewardEntry,
    }).signers([ctx.user]).rpc();
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.openRewardEntries).to.equal(0);
    expect(pool.openUserStakes).to.equal(0);
  });

  it("paused pool enters Closing without backfilling stopped emissions", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(20), rewardFunding: 1_000_000 });
    await stake(ctx);
    await sleep(1_200);
    await program.methods.pause().accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }]).rpc();
    const atPause = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    await sleep(1_200);
    await beginClose(ctx);
    const atClose = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    expect(atClose.config.emittedTotal.toString()).to.equal(atPause.config.emittedTotal.toString());
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).closing).to.equal(true);
    await unstake(ctx);
    await claim(ctx);
  });

  it("exhausted pool enters Closing without resuming or changing its reserve", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(10), rewardFunding: 0 });
    const before = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).rewardsExhausted).to.equal(true);
    await beginClose(ctx);
    const after = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    expect(after.config.emittedTotal.toString()).to.equal(before.config.emittedTotal.toString());
    expect((await program.account.poolState.fetch(ctx.poolState.publicKey)).closing).to.equal(true);
  });

  it("distributes rewards proportionally", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(1000) });

    await stake(ctx, new anchor.BN(100_000_000));
    await stake(
      ctx,
      new anchor.BN(200_000_000),
      ctx.secondUser,
      ctx.secondUserStake,
      ctx.secondUserStakingAta,
    );

    await sleep(5_000);

    await claim(ctx);
    await program.methods
      .claimReward()
      .accounts({
        user: ctx.secondUser.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.secondUserStake,
        rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.secondUserRewardEntry,
        rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.secondUserRewardAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([ctx.secondUser])
      .rpc();

    const firstReward = await getAccount(connection, ctx.userRewardAta);
    const secondReward = await getAccount(connection, ctx.secondUserRewardAta);

    expect(Number(secondReward.amount)).to.be.greaterThan(Number(firstReward.amount));
    expect(Number(firstReward.amount)).to.be.greaterThan(0);
  });

  it("withdraw_reward succeeds for admin", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    // 管理员可以随时取出奖励（不再要求 total_staked == 0）
    const before = await getAccount(connection, ctx.rewardVault);
    const withdrawAmount = new anchor.BN(1000);
    await withdrawReward(ctx, withdrawAmount);
    const after = await getAccount(connection, ctx.rewardVault);
    expect(Number(before.amount) - Number(after.amount)).to.equal(1000);
  });

  // ═══════════════════════════════════════════════════════════════════════
  //  边界条件测试
  // ═══════════════════════════════════════════════════════════════════════

  it("rejects stake with zero amount", async () => {
    const ctx = await setupPool();
    await expectRejects(stake(ctx, new anchor.BN(0)), "InvalidAmount");
  });

  it("rejects unstake with zero amount", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    await expectRejects(unstake(ctx, new anchor.BN(0)), "InvalidAmount");
  });

  it("rejects claim when no pending rewards", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    await sleep(1_500);
    await claim(ctx);
    await expectRejects(claim(ctx), "NoRewardsToClaim");
  });

  it("emergency withdraw works while pool is paused", async () => {
    const ctx = await setupPool();
    await stake(ctx);

    await program.methods
      .pause()
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }])
      .rpc();

    await program.methods
      .emergencyWithdraw()
      .accounts({
        user: ctx.user.publicKey,
        poolState: ctx.poolState.publicKey,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake,
        stakingVault: ctx.stakingVault,
        userStakingTokenAccount: ctx.userStakingAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([
        { pubkey: ctx.rewardConfig, isSigner: false, isWritable: true },
        { pubkey: ctx.userRewardEntry, isSigner: false, isWritable: true },
      ])
      .signers([ctx.user])
      .rpc();

    const userStake = await program.account.userStake.fetch(ctx.userStake);
    expect(userStake.amount.toNumber()).to.equal(0);
  });

  it("emergency withdraw works during cooldown", async () => {
    const ctx = await setupPool({ minStakeDuration: 3 });
    await stake(ctx);

    await program.methods
      .emergencyWithdraw()
      .accounts({
        user: ctx.user.publicKey,
        poolState: ctx.poolState.publicKey,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.userStake,
        stakingVault: ctx.stakingVault,
        userStakingTokenAccount: ctx.userStakingAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .remainingAccounts([
        { pubkey: ctx.rewardConfig, isSigner: false, isWritable: true },
        { pubkey: ctx.userRewardEntry, isSigner: false, isWritable: true },
      ])
      .signers([ctx.user])
      .rpc();

    const userStake = await program.account.userStake.fetch(ctx.userStake);
    expect(userStake.amount.toNumber()).to.equal(0);
  });

  it("blocks non-admin pause", async () => {
    const ctx = await setupPool();
    await expectRejects(
      program.methods
        .pause()
        .accounts({ admin: ctx.user.publicKey, poolState: ctx.poolState.publicKey })
        .signers([ctx.user])
        .rpc(),
      "Unauthorized",
    );
  });

  it("rejects using another user's userStake PDA", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    await stake(ctx, new anchor.BN(1_000_000), ctx.secondUser, ctx.secondUserStake, ctx.secondUserStakingAta);
    await expectRejects(
      program.methods
        .unstake(new anchor.BN(1_000_000))
        .accounts({
          user: ctx.user.publicKey,
          poolState: ctx.poolState.publicKey,
          stakingMint: ctx.stakingMint,
          vaultAuthority: ctx.vaultAuthority,
          userStake: ctx.secondUserStake,
          stakingVault: ctx.stakingVault,
          userStakingTokenAccount: ctx.userStakingAta,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .remainingAccounts([
          { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
          { pubkey: ctx.userRewardEntry, isWritable: true, isSigner: false },
        ])
        .signers([ctx.user])
        .rpc(),
      "ConstraintSeeds",
    );
  });

  it("full unstake clears user state", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    await unstake(ctx, new anchor.BN(100_000_000));

    const userStake = await program.account.userStake.fetch(ctx.userStake);
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);

    expect(userStake.amount.toNumber()).to.equal(0);
    expect(pool.totalStaked.toNumber()).to.equal(0);

    await waitForChainSecond(connection, provider, BigInt(userStake.initialStakeTime.toString()));
    await stake(ctx);
    const restarted = await program.account.userStake.fetch(ctx.userStake);
    expect(
      BigInt(restarted.initialStakeTime.toString()) > BigInt(userStake.initialStakeTime.toString()),
    ).to.equal(true);
    expect(restarted.initialStakeTime.toString()).to.equal(restarted.lastStakeTime.toString());
  });

  it("double claim fails", async () => {
    const ctx = await setupPool();
    await stake(ctx);
    await sleep(1_500);
    await claim(ctx);
    await expectRejects(claim(ctx), "NoRewardsToClaim");
  });

  it("update reward rate to zero preserves accrued rewards", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(5) });
    await stake(ctx);
    await sleep(2_000);

    await program.methods
      .updateRewardRate(new anchor.BN(0))
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig,
      })
      .rpc();

    await sleep(1_000);

    const before = await getAccount(connection, ctx.userRewardAta);
    await claim(ctx);
    const after = await getAccount(connection, ctx.userRewardAta);
    expect(Number(after.amount - before.amount)).to.be.greaterThan(0);

    await sleep(1_500);
    await expectRejects(claim(ctx), "NoRewardsToClaim");
  });

  it("close_pool returns rent to admin", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0) });
    await stake(ctx);
    await beginClose(ctx);
    await unstake(ctx);
    await closeUserAccounts(ctx);
    const rewardVault = await getAccount(connection, ctx.rewardVault);
    await withdrawReward(ctx, new anchor.BN(Number(rewardVault.amount)));

    await (program.methods as any)
      .removeReward()
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint,
        vaultAuthority: ctx.vaultAuthority,
        rewardVault: ctx.rewardVault,
        rewardConfig: ctx.rewardConfig,
        adminRewardTokenAccount: ctx.adminRewardAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .rpc();

    const balanceBefore = await connection.getBalance(admin.publicKey);
    await closePool(ctx);
    const balanceAfter = await connection.getBalance(admin.publicKey);

    expect(balanceAfter).to.be.greaterThan(balanceBefore);
  });

  it("multiple pools isolate user state", async () => {
    const pool1 = await setupPool({ rewardRate: new anchor.BN(100) });
    const pool2 = await setupPool({ rewardRate: new anchor.BN(200) });

    // 确保每个池子的 UserRewardEntry 都已初始化
    await initUserReward(pool1, pool1.user, pool1.rewardConfig);
    await initUserReward(pool2, pool2.user, pool2.rewardConfig);

    await stake(pool1, new anchor.BN(100_000_000));
    await stake(pool2, new anchor.BN(100_000_000));

    await sleep(3_000);

    await claim(pool1);
    await claim(pool2);

    const reward1 = await getAccount(connection, pool1.userRewardAta);
    const reward2 = await getAccount(connection, pool2.userRewardAta);

    expect(Number(reward1.amount)).to.be.greaterThan(0);
    expect(Number(reward2.amount)).to.be.greaterThan(0);
    // pool2 rate=200 > pool1 rate=100, 所以 reward2 应该更多
    expect(Number(reward2.amount)).to.be.greaterThan(Number(reward1.amount));
  });

  // ═══════════════════════════════════════════════════════════════════════
  //  固定锁仓 Boost 与预算账本测试
  // ═══════════════════════════════════════════════════════════════════════

  it("rejects legacy continuous boost configuration", async () => {
    const ctx = await setupPool();
    await expectRejects(
      program.methods
        .updateBoostConfig(20000, new anchor.BN(5))
        .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
        .rpc(),
      "InvalidBoostConfig",
    );
  });

  it("update_boost_config: rejects invalid boost bps < 10000", async () => {
    const ctx = await setupPool();

    await expectRejects(
      program.methods
        .updateBoostConfig(9999, new anchor.BN(5))
        .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
        .rpc(),
      "InvalidBoostConfig",
    );
  });

  it("update_boost_config: rejects non-admin caller", async () => {
    const ctx = await setupPool();

    await expectRejects(
      program.methods
        .updateBoostConfig(20000, new anchor.BN(5))
        .accounts({ admin: ctx.user.publicKey, poolState: ctx.poolState.publicKey })
        .signers([ctx.user])
        .rpc(),
      "Unauthorized",
    );
  });

  it("boost disabled by default — rewards proportional to amount only", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(1000) });
    // 默认 max_boost_bps=10000, boost_max_period=0 → boost 禁用

    // 两个用户同时质押相同金额
    await stake(ctx);
    await stake(
      ctx,
      new anchor.BN(100_000_000),
      ctx.secondUser,
      ctx.secondUserStake,
      ctx.secondUserStakingAta,
    );

    await sleep(3_000);

    await claim(ctx);
    await program.methods
      .claimReward()
      .accounts({
        user: ctx.secondUser.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.secondUserStake,
        rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.secondUserRewardEntry,
        rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.secondUserRewardAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([ctx.secondUser])
      .rpc();

    const reward1 = await getAccount(connection, ctx.userRewardAta);
    const reward2 = await getAccount(connection, ctx.secondUserRewardAta);

    // boost 禁用时，奖励与金额成比例（无时间加权）
    expect(Number(reward1.amount)).to.be.greaterThan(0);
    expect(Number(reward2.amount)).to.be.greaterThan(0);

    // 验证 total_boosted_shares == total_staked（boost 禁用时）
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.totalBoostedShares.toNumber()).to.equal(pool.totalStaked.toNumber());
  });

  it.skip("旧连续增长 Boost 场景已由固定锁仓测试取代", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(1000) });

    // 设置 boost：2x 最大倍数，5 秒达到
    await program.methods
      .updateBoostConfig(20000, new anchor.BN(5))
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .rpc();

    // 用户 A 质押
    await stake(ctx);

    // 等待 5+ 秒让 boost 达到最大
    await sleep(6_000);

    // 用户 A 领取奖励（此时 duration >= 5s → boost = 2x）
    await claim(ctx);
    const rewardA = await getAccount(connection, ctx.userRewardAta);
    const rewardAAmount = Number(rewardA.amount);
    expect(rewardAAmount).to.be.greaterThan(0);

    // 用户 B 在此时质押（duration=0 → boost=1x）
    await stake(
      ctx,
      new anchor.BN(100_000_000),
      ctx.secondUser,
      ctx.secondUserStake,
      ctx.secondUserStakingAta,
    );

    // 等待一段时间让 B 累积奖励
    await sleep(3_000);

    // B 领取奖励
    await program.methods
      .claimReward()
      .accounts({
        user: ctx.secondUser.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.secondUserStake,
        rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.secondUserRewardEntry,
        rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.secondUserRewardAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([ctx.secondUser])
      .rpc();
    const rewardB = await getAccount(connection, ctx.secondUserRewardAta);
    const rewardBAmount = Number(rewardB.amount);

    // A 质押了 6 秒（boost 从 1x 增长到 2x），B 质押了 3 秒（boost 从 1x 增长）
    // A 应该获得更多奖励
    expect(rewardAAmount).to.be.greaterThan(rewardBAmount);
  });

  it.skip("旧连续增长 Boost 份额场景已由固定锁仓测试取代", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(1000) });

    // 设置 boost：2x 最大倍数，10 秒达到
    await program.methods
      .updateBoostConfig(20000, new anchor.BN(10))
      .accounts({ admin: admin.publicKey, poolState: ctx.poolState.publicKey })
      .rpc();

    // 初始状态
    let pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.totalBoostedShares.toNumber()).to.equal(0);
    expect(pool.totalStaked.toNumber()).to.equal(0);

    // 质押
    await stake(ctx);

    pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.totalStaked.toNumber()).to.equal(100_000_000);
    // duration=0 → boosted=amount → total_boosted_shares = total_staked
    expect(pool.totalBoostedShares.toNumber()).to.equal(100_000_000);

    // 等待 boost 增长
    await sleep(6_000);

    // 部分解押
    await unstake(ctx, new anchor.BN(50_000_000));

    pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.totalStaked.toNumber()).to.equal(50_000_000);
    // unstake 重置 initial_stake_time → duration=0 → boosted=amount
    expect(pool.totalBoostedShares.toNumber()).to.equal(50_000_000);

    // 全部解押
    await unstake(ctx, new anchor.BN(50_000_000));

    pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.totalStaked.toNumber()).to.equal(0);
    expect(pool.totalBoostedShares.toNumber()).to.equal(0);
  });

  it("reserves only funded emissions and protects committed rewards", async () => {
    const ctx = await setupPool({ rewardFunding: 100, rewardRate: new anchor.BN(30) });
    await stake(ctx);
    const started = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    await waitForChainSecond(connection, provider, BigInt(started.lastRewardTime.toString()));
    // 失败的 Withdraw 会回滚懒结算；成功 Pause 后才能检查已承诺余额。
    await program.methods.pause().accounts({
      admin: admin.publicKey,
      poolState: ctx.poolState.publicKey,
    }).remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }]).rpc();
    await expectRejects(withdrawReward(ctx, new anchor.BN(100)), "InsufficientRewardVaultBalance");
    const config = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const vault = await getAccount(connection, ctx.rewardVault);
    expect(config.emittedTotal.toNumber()).to.be.greaterThan(0);
    expect(config.emittedTotal.toNumber()).to.be.at.most(100);
    expect(config.freeBudget.toNumber() + config.reservedUnclaimed.toNumber()).to.be.at.most(
      Number(vault.amount),
    );
    await claim(ctx);
    const after: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(after.paidTotal.toNumber()).to.be.greaterThan(0);
    expect(after.emittedTotal.toNumber()).to.equal(
      after.paidTotal.toNumber() +
        after.reservedUnclaimed.toNumber() +
        after.forfeitedTotal.toNumber() +
        after.dustReclaimedTotal.toNumber(),
    );
  });

  it("reclaims index dust after every staker exits", async () => {
    const ctx = await setupPool({ rewardFunding: 1, rewardRate: new anchor.BN(0) });
    await stake(ctx, new anchor.BN(1));
    await stake(
      ctx,
      new anchor.BN(1),
      ctx.secondUser,
      ctx.secondUserStake,
      ctx.secondUserStakingAta,
    );
    await program.methods
      .updateRewardRate(new anchor.BN(1))
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig,
      })
      .rpc();
    const started = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    await waitForChainSecond(connection, provider, BigInt(started.lastRewardTime.toString()));
    await program.methods
      .updateRewardRate(new anchor.BN(0))
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig,
      })
      .rpc();
    await unstake(ctx, new anchor.BN(1));
    await unstake(
      ctx,
      new anchor.BN(1),
      ctx.secondUser,
      ctx.secondUserStake,
      ctx.secondUserStakingAta,
    );
    const config: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.totalBoostedShares.toNumber()).to.equal(0);
    expect(config.reservedUnclaimed.toNumber()).to.equal(0);
    expect(config.settledPendingTotal.toNumber()).to.equal(0);
    expect(config.freeBudget.toNumber()).to.equal(1);
    expect(config.dustReclaimedTotal.toNumber()).to.equal(1);
    await withdrawReward(ctx, new anchor.BN(1));
    const vault = await getAccount(connection, ctx.rewardVault);
    expect(vault.amount).to.equal(0n);
  });

  it("preserves earned pending after full unstake", async () => {
    const ctx = await setupPool({ rewardFunding: 1_000, rewardRate: new anchor.BN(10) });
    await stake(ctx);
    await sleep(1_200);
    await unstake(ctx);
    const entry: any = await program.account.userRewardEntry.fetch(ctx.userRewardEntry);
    const before: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(entry.pendingReward.toNumber()).to.be.greaterThan(0);
    expect(before.reservedUnclaimed.toNumber()).to.be.at.least(entry.pendingReward.toNumber());
    expect(before.settledPendingTotal.toNumber()).to.equal(entry.pendingReward.toNumber());
    await claim(ctx);
    const after: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const rewardAta = await getAccount(connection, ctx.userRewardAta);
    expect(rewardAta.amount).to.equal(BigInt(entry.pendingReward.toString()));
    expect(after.settledPendingTotal.toNumber()).to.equal(0);
  });

  it("splits a frozen emission index across 1x and 2x users without retroactive rewards", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(300), rewardFunding: 1_000_000 });
    await stake(ctx, new anchor.BN(100));
    await sleep(1_200);
    await initUserReward(ctx, ctx.secondUser, ctx.rewardConfig);
    await (program.methods as any)
      .stakeWithLock(new anchor.BN(100), new anchor.BN(15_552_000))
      .accounts({
        user: ctx.secondUser.publicKey,
        poolState: ctx.poolState.publicKey,
        stakingMint: ctx.stakingMint,
        vaultAuthority: ctx.vaultAuthority,
        userStakingTokenAccount: ctx.secondUserStakingAta,
        stakingVault: ctx.stakingVault,
        userStake: ctx.secondUserStake,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts([
        { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
        { pubkey: ctx.secondUserRewardEntry, isWritable: true, isSigner: false },
      ])
      .signers([ctx.secondUser])
      .rpc();

    const joined: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const bEntry: any = await program.account.userRewardEntry.fetch(ctx.secondUserRewardEntry);
    const pool = await program.account.poolState.fetch(ctx.poolState.publicKey);
    expect(pool.totalBoostedShares.toNumber()).to.equal(300);
    expect(bEntry.pendingReward.toNumber()).to.equal(0);
    expect(BigInt(bEntry.rewardDebt.toString())).to.equal(
      200n * BigInt(joined.accRewardPerShare.toString()),
    );

    await sleep(1_200);
    await program.methods
      .updateRewardRate(new anchor.BN(0))
      .accounts({
        admin: admin.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardConfig: ctx.rewardConfig,
      })
      .rpc();
    const frozen: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const index = BigInt(frozen.accRewardPerShare.toString());
    const expectedA = (100n * index) / 1_000_000_000_000n;
    const expectedB = (200n * index - BigInt(bEntry.rewardDebt.toString())) / 1_000_000_000_000n;
    expect(expectedA > 0n).to.equal(true);
    expect(expectedB > 0n).to.equal(true);

    await program.methods
      .claimReward()
      .accounts({
        user: ctx.secondUser.publicKey,
        poolState: ctx.poolState.publicKey,
        rewardMint: ctx.rewardMint,
        vaultAuthority: ctx.vaultAuthority,
        userStake: ctx.secondUserStake,
        rewardConfig: ctx.rewardConfig,
        userRewardEntry: ctx.secondUserRewardEntry,
        rewardVault: ctx.rewardVault,
        userRewardTokenAccount: ctx.secondUserRewardAta,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([ctx.secondUser])
      .rpc();
    await claim(ctx);
    const aBalance = await getAccount(connection, ctx.userRewardAta);
    const bBalance = await getAccount(connection, ctx.secondUserRewardAta);
    const after: any = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    const vault = await getAccount(connection, ctx.rewardVault);
    expect(aBalance.amount).to.equal(expectedA);
    expect(bBalance.amount).to.equal(expectedB);
    expect(after.paidTotal.toString()).to.equal((expectedA + expectedB).toString());
    expect(after.settledPendingTotal.toNumber()).to.equal(0);
    expect(
      BigInt(after.freeBudget.toString()) + BigInt(after.reservedUnclaimed.toString()) <=
        vault.amount,
    ).to.equal(true);
  });

  it("fixed 90-day lock keeps its tier and extends on additional stake", async () => {
    const ctx = await setupPool();
    await initUserReward(ctx, ctx.user, ctx.rewardConfig);
    const lockedStake = (amount: anchor.BN, duration: number) =>
      (program.methods as any)
        .stakeWithLock(amount, new anchor.BN(duration))
        .accounts({
          user: ctx.user.publicKey,
          poolState: ctx.poolState.publicKey,
          stakingMint: ctx.stakingMint,
          vaultAuthority: ctx.vaultAuthority,
          userStakingTokenAccount: ctx.userStakingAta,
          stakingVault: ctx.stakingVault,
          userStake: ctx.userStake,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .remainingAccounts([
          { pubkey: ctx.rewardConfig, isWritable: true, isSigner: false },
          { pubkey: ctx.userRewardEntry, isWritable: true, isSigner: false },
        ])
        .signers([ctx.user])
        .rpc();
    await lockedStake(new anchor.BN(100), 7_776_000);
    const first: any = await program.account.userStake.fetch(ctx.userStake);
    expect(first.boostedShares.toNumber()).to.equal(150);
    const firstUnlock = first.unlockTime.toNumber();
    await lockedStake(new anchor.BN(100), 7_776_000);
    const second: any = await program.account.userStake.fetch(ctx.userStake);
    expect(second.boostedShares.toNumber()).to.equal(300);
    expect(second.unlockTime.toNumber()).to.be.at.least(firstUnlock);
    await expectRejects(unstake(ctx, new anchor.BN(1)), "CooldownNotMet");
    await expectRejects(lockedStake(new anchor.BN(1), 0), "InvalidBoostConfig");
  });

  it("direct reward transfer is not budget and is recovered atomically only at final clearing", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 1_000_000 });
    await mintTo(connection, payer, ctx.rewardMint, ctx.adminRewardAta, admin, 500_000n);
    expect((await getAccount(connection, ctx.adminRewardAta)).amount >= 500_000n).to.equal(true);
    await transfer(connection, payer, ctx.adminRewardAta, ctx.rewardVault, admin, 500_000n);
    let config = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(config.freeBudget.toString()).to.equal("1000000");
    await withdrawReward(ctx, new anchor.BN(1_000_000));
    config = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(config.freeBudget.toString()).to.equal("0");
    expect(config.reservedUnclaimed.toString()).to.equal("0");
    await expectRejects(removeRewardConfig(ctx), "PoolNotClosed");

    await beginClose(ctx);
    const before = await getAccount(connection, ctx.adminRewardAta);
    const signature = await removeRewardConfig(ctx);
    const after = await getAccount(connection, ctx.adminRewardAta);
    expect(after.amount - before.amount).to.equal(500_000n);
    expect(await connection.getAccountInfo(ctx.rewardVault)).to.be.null;
    expect(await connection.getAccountInfo(ctx.rewardConfig)).to.be.null;
    await assertSurplusEvent(signature, "RewardSurplusRecoveredEvent", 500_000n, ctx.adminRewardAta);
    await expectRejects(removeRewardConfig(ctx), "AccountNotInitialized");
    await closePool(ctx);
    expect(await connection.getAccountInfo(ctx.poolState.publicKey)).to.be.null;
  });

  it("reserved and settled pending prevent reward removal until user accounts are closed", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(100), rewardFunding: 1_000_000 });
    await stake(ctx);
    await sleep(1_200);
    await beginClose(ctx);
    const accrued = await assertRewardLedger(ctx.rewardConfig, ctx.rewardVault);
    expect(accrued.config.reservedUnclaimed.toNumber()).to.be.greaterThan(0);
    await mintTo(connection, payer, ctx.rewardMint, ctx.adminRewardAta, admin, 1n);
    expect((await getAccount(connection, ctx.adminRewardAta)).amount >= 1n).to.equal(true);
    await transfer(connection, payer, ctx.adminRewardAta, ctx.rewardVault, admin, 1n);
    await expectRejects(removeRewardConfig(ctx), "OutstandingUserAccounts");

    await unstake(ctx);
    const entry = await program.account.userRewardEntry.fetch(ctx.userRewardEntry);
    expect(entry.pendingReward.toNumber()).to.be.greaterThan(0);
    await expectRejects(removeRewardConfig(ctx), "OutstandingUserAccounts");
    await claim(ctx);
    await closeUserAccounts(ctx);
    const config = await program.account.rewardConfig.fetch(ctx.rewardConfig);
    expect(config.reservedUnclaimed.toString()).to.equal("0");
    expect(config.settledPendingTotal.toString()).to.equal("0");
    await withdrawReward(ctx, config.freeBudget);
    const before = await getAccount(connection, ctx.adminRewardAta);
    await removeRewardConfig(ctx);
    const after = await getAccount(connection, ctx.adminRewardAta);
    expect(after.amount - before.amount).to.equal(1n);
  });

  it("surplus in one of two reward vaults cannot touch the other mint", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    const rewardMint2 = await createMint(connection, payer, admin.publicKey, null, 6);
    const adminAta2 = await createAssociatedTokenAccount(connection, payer, rewardMint2, admin.publicKey);
    const vault2 = getAssociatedTokenAddressSync(rewardMint2, ctx.vaultAuthority, true);
    const config2 = findRewardConfig(ctx.poolState.publicKey, rewardMint2);
    await (program.methods as any).addReward(new anchor.BN(0)).accounts({
      admin: admin.publicKey, poolState: ctx.poolState.publicKey,
      rewardMint: rewardMint2, vaultAuthority: ctx.vaultAuthority,
      rewardVault: vault2, rewardConfig: config2, tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
      rent: SYSVAR_RENT_PUBKEY,
    }).remainingAccounts([{ pubkey: ctx.rewardConfig, isWritable: true, isSigner: false }]).rpc();
    await mintTo(connection, payer, rewardMint2, adminAta2, admin, 1n);
    await transfer(connection, payer, adminAta2, vault2, admin, 1n);
    await beginClose(ctx, [ctx.rewardConfig, config2]);
    await removeRewardConfig(ctx, ctx.rewardMint, ctx.rewardConfig, ctx.rewardVault, ctx.adminRewardAta, [config2]);
    const before = await getAccount(connection, adminAta2);
    await removeRewardConfig(ctx, rewardMint2, config2, vault2, adminAta2);
    const after = await getAccount(connection, adminAta2);
    expect(after.amount - before.amount).to.equal(1n);
    expect(await connection.getAccountInfo(vault2)).to.be.null;
    await closePool(ctx);
  });

  it("reward surplus rejects non-admin, wrong mint, owner, vault and pool", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    const other = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    await mintTo(connection, payer, ctx.rewardMint, ctx.adminRewardAta, admin, 1n);
    await transfer(connection, payer, ctx.adminRewardAta, ctx.rewardVault, admin, 1n);
    await beginClose(ctx);
    const accounts = {
      admin: admin.publicKey, poolState: ctx.poolState.publicKey,
      rewardMint: ctx.rewardMint, vaultAuthority: ctx.vaultAuthority,
      rewardVault: ctx.rewardVault, rewardConfig: ctx.rewardConfig,
      adminRewardTokenAccount: ctx.adminRewardAta, tokenProgram: TOKEN_PROGRAM_ID,
    };
    const remove = (changes: object) => (program.methods as any).removeReward()
      .accounts({ ...accounts, ...changes }).rpc();
    await expectRejects(
      (program.methods as any).removeReward().accounts({
        ...accounts, admin: ctx.user.publicKey, adminRewardTokenAccount: ctx.userRewardAta,
      }).signers([ctx.user]).rpc(),
      "Unauthorized",
    );
    await expectRejects(remove({ adminRewardTokenAccount: ctx.wrongUserStakingAta }), "InvalidRewardMint");
    await expectRejects(remove({ adminRewardTokenAccount: ctx.userRewardAta }), "InvalidTokenOwner");
    await expectRejects(remove({ rewardVault: ctx.stakingVault }), "InvalidRewardVault");
    await expectRejects(remove({ rewardConfig: other.rewardConfig }), "InvalidRewardVault");
    const before = await getAccount(connection, ctx.rewardVault);
    expect(before.amount).to.equal(1n);
    await removeRewardConfig(ctx);
    expect(await connection.getAccountInfo(ctx.rewardVault)).to.be.null;
  });

  it("staking surplus cannot be taken while principal exists and is swept on finalize", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    await stake(ctx);
    await transfer(connection, payer, ctx.userStakingAta, ctx.stakingVault, ctx.user, 1n);
    await beginClose(ctx);
    await expectRejects(closePool(ctx), "OutstandingUserAccounts");
    await unstake(ctx);
    await expectRejects(closePool(ctx), "OutstandingUserAccounts");
    await closeUserAccounts(ctx);
    await removeRewardConfig(ctx);
    const adminStakingAta = getAssociatedTokenAddressSync(ctx.stakingMint, admin.publicKey);
    const before = await getAccount(connection, adminStakingAta);
    const signature = await closePool(ctx);
    const after = await getAccount(connection, adminStakingAta);
    expect(after.amount - before.amount).to.equal(1n);
    expect(await connection.getAccountInfo(ctx.stakingVault)).to.be.null;
    expect(await connection.getAccountInfo(ctx.poolState.publicKey)).to.be.null;
    await assertSurplusEvent(signature, "StakingSurplusRecoveredEvent", 1n, adminStakingAta);
    await expectRejects(closePool(ctx), "AccountNotInitialized");
  });

  it("staking surplus rejects wrong recipient and wrong vault", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    const other = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    await transfer(connection, payer, ctx.userStakingAta, ctx.stakingVault, ctx.user, 1n);
    await beginClose(ctx);
    await removeRewardConfig(ctx);
    const adminStakingAta = await createAssociatedTokenAccount(connection, payer, ctx.stakingMint, admin.publicKey);
    const accounts = {
      admin: admin.publicKey, poolState: ctx.poolState.publicKey,
      vaultAuthority: ctx.vaultAuthority, stakingVault: ctx.stakingVault,
      adminStakingTokenAccount: adminStakingAta, tokenProgram: TOKEN_PROGRAM_ID,
    };
    const close = (changes: object) => (program.methods as any).closePool()
      .accounts({ ...accounts, ...changes }).rpc();
    await expectRejects(close({ adminStakingTokenAccount: ctx.userRewardAta }), "InvalidStakingMint");
    await expectRejects(close({ adminStakingTokenAccount: ctx.userStakingAta }), "InvalidTokenOwner");
    await expectRejects(close({ stakingVault: ctx.userStakingAta }), "InvalidStakingVault");
    await expectRejects(close({ poolState: other.poolState.publicKey, vaultAuthority: other.vaultAuthority }), "InvalidStakingVault");
    await closePool(ctx);
  });

  it("reward surplus handles values above JavaScript's safe integer range", async () => {
    const ctx = await setupPool({ rewardRate: new anchor.BN(0), rewardFunding: 0 });
    const amount = 9_007_199_254_740_993n;
    await mintTo(connection, payer, ctx.rewardMint, ctx.adminRewardAta, admin, amount);
    await transfer(connection, payer, ctx.adminRewardAta, ctx.rewardVault, admin, amount);
    await beginClose(ctx);
    const before = await getAccount(connection, ctx.adminRewardAta);
    await removeRewardConfig(ctx);
    const after = await getAccount(connection, ctx.adminRewardAta);
    expect(after.amount - before.amount).to.equal(amount);
  });
});
