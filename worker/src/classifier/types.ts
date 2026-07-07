import type { SetupTag } from '@trench/shared';

/** One point sampled from the price feed (every POLL_INTERVAL_MS). */
export interface Sample {
  at: number;
  priceUsd: number;
  volM5Usd: number;
  buysM5: number;
  sellsM5: number;
}

export interface DetectResult {
  matched: boolean;
  /** Human-readable evidence when matched, e.g. "+11.2% over 2m, buys rising". */
  detail?: string;
}

/**
 * One setup pattern. Adding a new setup = one new file implementing this,
 * registered in classifier/index.ts — the listener and safety modules are
 * never touched.
 */
export interface SetupDetector {
  readonly tag: Exclude<SetupTag, 'unclassified'>;
  /** samples are oldest → newest. Must be pure — no I/O. */
  detect(samples: Sample[]): DetectResult;
}
