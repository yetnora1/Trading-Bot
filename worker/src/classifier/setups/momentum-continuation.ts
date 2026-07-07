import type { Sample, SetupDetector } from '../types';

/** ~2 minutes of 10s samples. */
const WINDOW = 12;
const MIN_GAIN = 0.08;
const MAX_PULLBACK = 0.1;

const avg = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((s, x) => s + x, 0) / xs.length);

/**
 * momentum-continuation: sustained price increase over the trailing window
 * with rising buy count and no sharp reversal.
 */
export const momentumContinuation: SetupDetector = {
  tag: 'momentum-continuation',

  detect(samples: Sample[]) {
    if (samples.length < WINDOW) return { matched: false };
    const win = samples.slice(-WINDOW);
    const first = win[0]!.priceUsd;
    const last = win[win.length - 1]!.priceUsd;
    if (first <= 0) return { matched: false };

    const gain = last / first - 1;
    if (gain < MIN_GAIN) return { matched: false };

    // No sharp reversal: never fell more than 10% off the running peak.
    let peak = 0;
    let maxPullback = 0;
    for (const s of win) {
      peak = Math.max(peak, s.priceUsd);
      maxPullback = Math.max(maxPullback, 1 - s.priceUsd / peak);
    }
    if (maxPullback > MAX_PULLBACK) return { matched: false };

    // Rising buy pressure: recent buys above earlier buys, and buys above sells.
    const half = Math.floor(win.length / 2);
    const olderBuys = avg(win.slice(0, half).map((s) => s.buysM5));
    const recentBuys = avg(win.slice(half).map((s) => s.buysM5));
    const recentSells = avg(win.slice(half).map((s) => s.sellsM5));
    if (recentBuys <= olderBuys || recentBuys <= recentSells) return { matched: false };

    return {
      matched: true,
      detail: `+${(gain * 100).toFixed(1)}% over window, buys/5m ${olderBuys.toFixed(0)}→${recentBuys.toFixed(0)}, max pullback ${(maxPullback * 100).toFixed(1)}%`,
    };
  },
};
