import { setTimeout as sleep } from 'node:timers/promises';
import { createLogger } from '@trench/shared';
import { LruSet } from '../solana/bytes';
import type { RpcProvider } from '../solana/rpc';
import type { CandidateToken, LaunchSource } from './types';

const log = createLogger('listener');

/**
 * When this many extractions are already queued behind the rate limiter,
 * newly matched logs are dropped instead of queued — a launch burst must
 * never turn into an unbounded backlog of RPC calls on a free tier.
 */
const MAX_EXTRACT_BACKLOG = 50;

export interface ListenerHandle {
  stop(): Promise<void>;
}

/**
 * Subscribes to each source's program logs over the provider WebSocket,
 * reconnecting on drops, and hands deduplicated candidates to `onCandidate`.
 */
export function startListener(
  provider: RpcProvider,
  sources: LaunchSource[],
  onCandidate: (candidate: CandidateToken) => Promise<void>,
): ListenerHandle {
  let stopped = false;
  const aborts: AbortController[] = [];
  const seenMints = new LruSet(4000);
  let droppedForBacklog = 0;

  async function runSource(source: LaunchSource): Promise<void> {
    while (!stopped) {
      const abort = new AbortController();
      aborts.push(abort);
      try {
        const notifications = await provider.subscriptions
          .logsNotifications({ mentions: [source.programId] }, { commitment: 'confirmed' })
          .subscribe({ abortSignal: abort.signal });
        log.info({ source: source.name }, 'subscribed to program logs');

        for await (const notification of notifications) {
          if (stopped) break;
          const { err, logs, signature } = notification.value;
          if (err) continue; // failed transactions can't have created a pool
          if (!logs || !source.matches(logs)) continue;

          if (provider.limiter.backlog > MAX_EXTRACT_BACKLOG) {
            droppedForBacklog += 1;
            if (droppedForBacklog % 25 === 1) {
              log.warn(
                { dropped: droppedForBacklog, source: source.name },
                'extraction backlog full — shedding candidates to respect the RPC rate limit',
              );
            }
            continue;
          }

          void source
            .extract({ signature: String(signature), logs }, provider)
            .then(async (candidate) => {
              if (!candidate || seenMints.has(candidate.mint)) return;
              seenMints.add(candidate.mint);
              await onCandidate(candidate);
            })
            .catch((error) => {
              log.debug({ source: source.name, error: String(error) }, 'candidate extraction failed');
            });
        }
      } catch (error) {
        if (!stopped) {
          log.warn({ source: source.name, error: String(error) }, 'subscription dropped — reconnecting');
        }
      }
      if (!stopped) await sleep(3000);
    }
  }

  const tasks = sources.map((source) => runSource(source));

  return {
    async stop() {
      stopped = true;
      for (const abort of aborts) abort.abort();
      await Promise.allSettled(tasks);
    },
  };
}
