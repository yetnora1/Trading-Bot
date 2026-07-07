import { createLogger, loadConfig, prisma, type AppConfig } from '@trench/shared';
import { startClassifierWorker } from './classifier/worker';
import { PaperSwapExecutor } from './engine/paper-executor';
import { startTrader } from './engine/trader';
import type { SwapExecutor } from './engine/types';
import { JupiterClient } from './jupiter/client';
import { startListener } from './listener/index';
import { meteoraDammSource, meteoraDlmmSource } from './listener/sources/meteora';
import { pumpFunSource } from './listener/sources/pumpfun';
import { raydiumSource } from './listener/sources/raydium';
import { DexScreenerFeed } from './market/price-feed';
import { startSafetyWorker } from './safety/worker';
import { createRpcProvider } from './solana/rpc';

const log = createLogger('main');

function printBanner(cfg: AppConfig, role: 'observe' | 'trade'): void {
  const line = '─'.repeat(66);
  console.log(line);
  console.log(` trench-observer · role: ${role.toUpperCase()}`);
  if (role === 'observe') {
    console.log(' observer only — discovering, scoring, and tagging. No trading.');
  } else if (cfg.tradingMode === 'paper') {
    console.log(' MODE: PAPER — simulated fills against live prices. Zero real');
    console.log(' transactions. Realized P&L (closed trades) is the headline metric.');
  } else {
    console.log(' MODE: LIVE — real swaps, real money at risk.');
  }
  console.log(
    ` limits: ${cfg.limits.maxPositionSol} SOL/position max · ` +
      `${cfg.limits.maxOpenPositions} open max · ` +
      `halt at −${cfg.limits.dailyLossHaltPct}% session realized P&L`,
  );
  console.log(' every risk score is an estimate from public data — not a guarantee');
  console.log(line);
}

async function buildExecutor(cfg: AppConfig, jupiter: JupiterClient, feed: DexScreenerFeed) {
  if (cfg.tradingMode === 'live') {
    // loadConfig already refused to run without the explicit risk
    // acknowledgement and a wallet key; both are re-checked there, not here.
    const [{ LiveSwapExecutor }, { loadWalletSigner }] = await Promise.all([
      import('./engine/live-executor'),
      import('./engine/wallet'),
    ]);
    const signer = await loadWalletSigner(cfg.walletSecretKey!);
    log.warn({ wallet: signer.address }, 'LIVE trading enabled for this dedicated project wallet');
    const provider = createRpcProvider(cfg);
    return new LiveSwapExecutor({ provider, jupiter, signer, cfg });
  }
  return new PaperSwapExecutor(feed, cfg);
}

async function main(): Promise<void> {
  const role = process.argv[2];
  if (role !== 'observe' && role !== 'trade') {
    console.error('usage: tsx src/index.ts <observe|trade>');
    console.error('  observe — Phase 0: listener + safety + classifier only, no trading');
    console.error('  trade   — adds the trading engine (paper by default; live only via env gates)');
    process.exit(1);
  }

  const cfg = loadConfig();
  printBanner(cfg, role);

  const provider = createRpcProvider(cfg);
  const feed = new DexScreenerFeed();
  const jupiter = new JupiterClient(cfg.jupiterBaseUrl);

  // Phase 0 pipeline — always on.
  const listener = startListener(
    provider,
    [pumpFunSource, raydiumSource, meteoraDlmmSource, meteoraDammSource],
    async (candidate) => {
      await prisma.token.upsert({
        where: { address: candidate.mint },
        update: {},
        create: {
          address: candidate.mint,
          symbol: candidate.symbol ?? candidate.mint.slice(0, 6),
          name: candidate.name,
          source: candidate.source,
          poolAddress: candidate.poolAddress,
          lpMint: candidate.lpMint,
        },
      });
      log.info(
        { mint: candidate.mint, symbol: candidate.symbol, source: candidate.source },
        'new candidate discovered',
      );
    },
  );
  const safety = startSafetyWorker({ provider, jupiter, feed, cfg });
  const classifier = startClassifierWorker({ feed, cfg });

  // Phase 1+ — only in the trade role.
  let trader: { stop(): void } | undefined;
  if (role === 'trade') {
    const executor: SwapExecutor = await buildExecutor(cfg, jupiter, feed);
    trader = startTrader({ executor, feed, cfg });
  }

  const shutdown = async (signal: string) => {
    log.info({ signal }, 'shutting down');
    trader?.stop();
    classifier.stop();
    safety.stop();
    await listener.stop();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  log.info({ role, tradingMode: role === 'trade' ? cfg.tradingMode : 'n/a' }, 'worker running');
  await new Promise(() => undefined); // run until signalled
}

main().catch((error) => {
  console.error(String(error?.message ?? error));
  process.exit(1);
});
