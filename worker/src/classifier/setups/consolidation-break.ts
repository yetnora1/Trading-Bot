import type { Sample, SetupDetector } from '../types';

/** ~4 minutes of band + the breakout samples, at 10s cadence. */
const BAND_SAMPLES = 24;
const BREAK_SAMPLES = 2;
const MAX_BAND_WIDTH = 0.06;
const BREAKOUT_MARGIN = 1.02;
const VOLUME_SPIKE_MULT = 2;
const MIN_SPIKE_VOL_USD = 250;

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * consolidation-break: price channels inside a tight band for several
 * minutes, then breaks above the range high on a volume spike.
 */
export const consolidationBreak: SetupDetector = {
  tag: 'consolidation-break',

  detect(samples: Sample[]) {
    if (samples.length < BAND_SAMPLES + BREAK_SAMPLES) return { matched: false };
    const band = samples.slice(-(BAND_SAMPLES + BREAK_SAMPLES), -BREAK_SAMPLES);
    const breakout = samples[samples.length - 1]!;

    const prices = band.map((s) => s.priceUsd);
    const high = Math.max(...prices);
    const low = Math.min(...prices);
    const mid = (high + low) / 2;
    if (mid <= 0 || (high - low) / mid > MAX_BAND_WIDTH) return { matched: false };

    if (breakout.priceUsd <= high * BREAKOUT_MARGIN) return { matched: false };

    const bandVol = median(band.map((s) => s.volM5Usd));
    const required = Math.max(bandVol * VOLUME_SPIKE_MULT, MIN_SPIKE_VOL_USD);
    if (breakout.volM5Usd < required) return { matched: false };

    return {
      matched: true,
      detail: `broke ${(((breakout.priceUsd - high) / high) * 100).toFixed(1)}% above a ${(((high - low) / mid) * 100).toFixed(1)}%-wide band on ${(breakout.volM5Usd / Math.max(bandVol, 1)).toFixed(1)}x volume`,
    };
  },
};
