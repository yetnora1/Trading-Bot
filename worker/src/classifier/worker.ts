import { setTimeout as sleep } from 'node:timers/promises';
import { createLogger, prisma, type AppConfig } from '@trench/shared';
import type { PriceFeed } from '../market/price-feed';
import { classify } from './index';
import type { Sample } from './types';

const log = createLogger('classifier');

const POLL_INTERVAL_MS = 10_000;
/** Keep ~15 minutes of samples per token. */
const MAX_SAMPLES = 90;
/** Stop watching a token that never forms a setup. */
const WATCH_TTL_MS = 45 * 60_000;
/** Drop after this many consecutive price-feed misses. */
const MAX_MISSES = 6;

interface Watched {
  samples: Sample[];
  misses: number;
  since: number;
}

export interface ClassifierWorkerHandle {
  stop(): void;
}

/**
 * Watches scored tokens under the risk threshold, samples the live price
 * feed into rolling windows, and tags the first setup that fires. Talks to
 * the rest of the system only through the DB, so the trader stays decoupled.
 */
export function startClassifierWorker(deps: { feed: PriceFeed; cfg: AppConfig }): ClassifierWorkerHandle {
  const { feed, cfg } = deps;
  let stopped = false;
  const watched = new Map<string, Watched>();

  async function adoptNewlyScored(): Promise<void> {
    const scored = await prisma.token.findMany({
      where: { status: 'scored', riskScore: { lte: cfg.entry.maxRiskScore } },
      take: 20,
    });
    if (scored.length === 0) return;
    await prisma.token.updateMany({
      where: { address: { in: scored.map((t) => t.address) } },
      data: { status: 'watching' },
    });
    for (const token of scored) {
      watched.set(token.address, { samples: [], misses: 0, since: Date.now() });
      log.info({ mint: token.address, symbol: token.symbol, riskScore: token.riskScore }, 'watching for a setup');
    }
  }

  async function dropToken(mint: string, why: string): Promise<void> {
    watched.delete(mint);
    await prisma.token.update({ where: { address: mint }, data: { status: 'dropped' } });
    log.info({ mint, why }, 'stopped watching');
  }

  async function sampleAndClassify(): Promise<void> {
    for (const [mint, state] of watched) {
      if (stopped) return;

      if (Date.now() - state.since > WATCH_TTL_MS) {
        await dropToken(mint, 'no setup within the watch window');
        continue;
      }

      const price = await feed.getPrice(mint);
      if (!price) {
        state.misses += 1;
        if (state.misses >= MAX_MISSES) await dropToken(mint, 'price feed lost the token');
        continue;
      }
      state.misses = 0;
      state.samples.push({
        at: price.at,
        priceUsd: price.priceUsd,
        volM5Usd: price.volM5Usd,
        buysM5: price.buysM5,
        sellsM5: price.sellsM5,
      });
      if (state.samples.length > MAX_SAMPLES) state.samples.shift();

      const result = classify(state.samples);
      if (result.tag !== 'unclassified') {
        watched.delete(mint); // tagged — the trader takes it from here (via the DB)
        await prisma.token.update({
          where: { address: mint },
          data: { setup: result.tag, setupTaggedAt: new Date() },
        });
        log.info({ mint, setup: result.tag, evidence: result.detail }, 'setup tagged');
      }
    }
  }

  void (async () => {
    // Re-adopt tokens that were mid-watch when the process last stopped.
    const carryover = await prisma.token.findMany({
      where: { status: 'watching', setup: 'unclassified' },
    });
    for (const token of carryover) {
      watched.set(token.address, { samples: [], misses: 0, since: Date.now() });
    }
    if (carryover.length > 0) log.info({ count: carryover.length }, 'resumed watching from previous run');

    while (!stopped) {
      try {
        await adoptNewlyScored();
        await sampleAndClassify();
      } catch (error) {
        log.error({ error: String(error) }, 'classifier loop iteration failed');
      }
      await sleep(POLL_INTERVAL_MS);
    }
  })();

  return { stop: () => void (stopped = true) };
}
