import type { Prisma } from '@prisma/client';
import { computeRealizedStats, prisma, type RealizedStats, type TradingMode } from '@trench/shared';

export type PositionWithToken = Prisma.PositionGetPayload<{ include: { token: true } }>;
export type TokenRow = Prisma.TokenGetPayload<Record<string, never>>;

export interface BreakerState {
  tradingHalted: boolean;
  haltReason: string | null;
  sessionRealizedPnl: number;
  sessionDate: string | null;
}

export interface DashboardData {
  dbOk: boolean;
  mode: TradingMode;
  stats: RealizedStats;
  openPositions: PositionWithToken[];
  closedPositions: PositionWithToken[];
  recentTokens: TokenRow[];
  breaker: BreakerState | null;
}

const EMPTY_STATS: RealizedStats = {
  closedCount: 0,
  totalRealizedPnl: 0,
  winRate: 0,
  avgWin: 0,
  avgLoss: 0,
  maxDrawdown: 0,
  curve: [],
};

/** Read-only queries — the dashboard never writes to the database. */
export async function getDashboardData(): Promise<DashboardData> {
  const mode: TradingMode = process.env.TRADING_MODE === 'live' ? 'live' : 'paper';
  try {
    const [openPositions, closedPositions, recentTokens, botState] = await Promise.all([
      prisma.position.findMany({
        where: { status: 'open', mode },
        include: { token: true },
        orderBy: { openedAt: 'desc' },
      }),
      prisma.position.findMany({
        where: { status: 'closed', mode },
        include: { token: true },
        orderBy: { closedAt: 'desc' },
        take: 200,
      }),
      prisma.token.findMany({ orderBy: { discoveredAt: 'desc' }, take: 30 }),
      prisma.botState.findUnique({ where: { id: 1 } }),
    ]);

    const stats = computeRealizedStats(
      closedPositions.map((p) => ({ realizedPnl: p.realizedPnl, closedAt: p.closedAt ?? p.openedAt })),
    );

    return {
      dbOk: true,
      mode,
      stats,
      openPositions,
      closedPositions,
      recentTokens,
      breaker: botState
        ? {
            tradingHalted: botState.tradingHalted,
            haltReason: botState.haltReason,
            sessionRealizedPnl: botState.sessionRealizedPnl,
            sessionDate: botState.sessionDate,
          }
        : null,
    };
  } catch {
    return {
      dbOk: false,
      mode,
      stats: EMPTY_STATS,
      openPositions: [],
      closedPositions: [],
      recentTokens: [],
      breaker: null,
    };
  }
}

export function formatSol(v: number, digits = 4): string {
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)} SOL`;
}

export function formatPrice(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (v === 0) return '0';
  return v >= 0.01 ? v.toFixed(4) : v.toExponential(2);
}

export function formatWhen(d: Date | null): string {
  if (!d) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
