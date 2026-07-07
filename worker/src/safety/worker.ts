import { setTimeout as sleep } from 'node:timers/promises';
import { createLogger, prisma } from '@trench/shared';
import { assessToken, type SafetyDeps } from './index';

const log = createLogger('safety');

/** Give indexers a moment before scoring, so market-data checks aren't all misses. */
const MIN_AGE_MS = 60_000;
const BATCH_SIZE = 3;
const LOOP_INTERVAL_MS = 4000;
const MAX_ATTEMPTS = 3;

export interface SafetyWorkerHandle {
  stop(): void;
}

/** Continuously scores tokens the listener wrote as status "new". */
export function startSafetyWorker(deps: SafetyDeps): SafetyWorkerHandle {
  let stopped = false;
  const attempts = new Map<string, number>();

  void (async () => {
    while (!stopped) {
      try {
        const batch = await prisma.token.findMany({
          where: { status: 'new', discoveredAt: { lte: new Date(Date.now() - MIN_AGE_MS) } },
          orderBy: { discoveredAt: 'asc' },
          take: BATCH_SIZE,
        });

        for (const token of batch) {
          if (stopped) break;
          try {
            const assessment = await assessToken(token, deps);
            await prisma.token.update({
              where: { address: token.address },
              data: {
                status: 'scored',
                riskScore: assessment.riskScore,
                redFlags: assessment.redFlags.map((f) => `${f.code}: ${f.detail}`),
                ...(assessment.symbol ? { symbol: assessment.symbol } : {}),
                ...(assessment.name ? { name: assessment.name } : {}),
                ...(assessment.liquidityUsd != null ? { liquidityUsd: assessment.liquidityUsd } : {}),
              },
            });
            attempts.delete(token.address);
            log.info(
              {
                mint: token.address,
                symbol: assessment.symbol ?? token.symbol,
                riskScore: assessment.riskScore,
                redFlags: assessment.redFlags.length,
              },
              'token scored (risk estimate, not a guarantee)',
            );
          } catch (error) {
            const n = (attempts.get(token.address) ?? 0) + 1;
            attempts.set(token.address, n);
            if (n >= MAX_ATTEMPTS) {
              attempts.delete(token.address);
              await prisma.token.update({
                where: { address: token.address },
                data: { status: 'dropped', redFlags: ['assessment-failed: checks errored repeatedly'] },
              });
              log.warn({ mint: token.address, error: String(error) }, 'dropping token — safety checks kept failing');
            }
          }
        }
      } catch (error) {
        log.error({ error: String(error) }, 'safety loop iteration failed');
      }
      await sleep(LOOP_INTERVAL_MS);
    }
  })();

  return { stop: () => void (stopped = true) };
}
