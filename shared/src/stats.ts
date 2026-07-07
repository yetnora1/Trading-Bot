/**
 * Realized-P&L statistics over CLOSED trades — the headline numbers.
 *
 * Hard rule: win rate is never reported alone. Anything that surfaces these
 * stats must show winRate together with avgWin, avgLoss, and maxDrawdown.
 */

export interface ClosedPositionLike {
  realizedPnl: number;
  closedAt: Date;
}

export interface EquityPoint {
  at: Date;
  /** Cumulative realized P&L in SOL up to this close. */
  cumulativePnl: number;
}

export interface RealizedStats {
  closedCount: number;
  totalRealizedPnl: number;
  /** Fraction of closed positions with positive realized P&L, 0–1. */
  winRate: number;
  /** Average realized P&L of winning positions, SOL. */
  avgWin: number;
  /** Average realized P&L of losing positions, SOL (negative). */
  avgLoss: number;
  /** Largest peak-to-trough fall of the cumulative realized curve, SOL (>= 0). */
  maxDrawdown: number;
  curve: EquityPoint[];
}

export function computeRealizedStats(closed: ClosedPositionLike[]): RealizedStats {
  const sorted = [...closed].sort((a, b) => a.closedAt.getTime() - b.closedAt.getTime());

  const wins = sorted.filter((p) => p.realizedPnl > 0);
  const losses = sorted.filter((p) => p.realizedPnl < 0);

  let cumulative = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const curve: EquityPoint[] = sorted.map((p) => {
    cumulative += p.realizedPnl;
    peak = Math.max(peak, cumulative);
    maxDrawdown = Math.max(maxDrawdown, peak - cumulative);
    return { at: p.closedAt, cumulativePnl: cumulative };
  });

  const avg = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((s, x) => s + x, 0) / xs.length);

  return {
    closedCount: sorted.length,
    totalRealizedPnl: cumulative,
    winRate: sorted.length === 0 ? 0 : wins.length / sorted.length,
    avgWin: avg(wins.map((p) => p.realizedPnl)),
    avgLoss: avg(losses.map((p) => p.realizedPnl)),
    maxDrawdown,
    curve,
  };
}
