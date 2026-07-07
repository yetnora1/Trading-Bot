import { setTimeout as sleep } from 'node:timers/promises';
import { createLogger, prisma, type AppConfig } from '@trench/shared';
import type { PriceFeed } from '../market/price-feed';
import { CircuitBreaker } from '../positions/circuit-breaker';
import { PositionManager } from '../positions/manager';
import type { SwapExecutor } from './types';

const log = createLogger('trader');

const LOOP_INTERVAL_MS = 7000;
/** Only enter on setups tagged within the last 5 minutes — stale signals rot fast here. */
const ENTRY_FRESHNESS_MS = 5 * 60_000;

export interface TraderHandle {
  stop(): void;
}

/**
 * The trading loop shared by paper and live: pick fresh, low-risk-score,
 * setup-tagged tokens from the DB (written by the classifier), open capped
 * positions, and mark open positions so the manager can run its exits.
 */
export function startTrader(deps: { executor: SwapExecutor; feed: PriceFeed; cfg: AppConfig }): TraderHandle {
  const { executor, feed, cfg } = deps;
  const breaker = new CircuitBreaker(cfg);
  const manager = new PositionManager(executor, breaker, cfg);
  let stopped = false;

  async function tryEntries(): Promise<void> {
    const gate = await breaker.canOpen();
    if (!gate.ok) return;

    const openCount = await prisma.position.count({
      where: { status: 'open', mode: executor.mode },
    });
    if (openCount >= cfg.limits.maxOpenPositions) return;

    const candidates = await prisma.token.findMany({
      where: {
        status: 'watching',
        setup: { not: 'unclassified' },
        setupTaggedAt: { gte: new Date(Date.now() - ENTRY_FRESHNESS_MS) },
        riskScore: { lte: cfg.entry.maxRiskScore },
        liquidityUsd: { gte: cfg.entry.minLiquidityUsd },
        positions: { none: {} }, // one shot per token, ever — no re-entries
      },
      orderBy: { setupTaggedAt: 'desc' },
      take: cfg.limits.maxOpenPositions - openCount,
    });

    for (const token of candidates) {
      if (stopped) return;
      await manager.openPosition(token);
    }
  }

  async function markOpenPositions(): Promise<void> {
    const open = await prisma.position.findMany({
      where: { status: 'open', mode: executor.mode },
      select: { id: true, tokenAddress: true },
    });
    for (const pos of open) {
      if (stopped) return;
      const price = await feed.getPrice(pos.tokenAddress);
      if (!price?.priceSol || price.priceSol <= 0) continue;
      await manager.onMark(pos.id, price.priceSol);
    }
  }

  void (async () => {
    log.info({ mode: executor.mode }, 'trader started');
    while (!stopped) {
      try {
        await tryEntries();
        await markOpenPositions();
      } catch (error) {
        log.error({ error: String(error) }, 'trader loop iteration failed');
      }
      await sleep(LOOP_INTERVAL_MS);
    }
  })();

  return { stop: () => void (stopped = true) };
}
