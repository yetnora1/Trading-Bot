import { AutoRefresh } from '@/components/AutoRefresh';
import { PnlChart } from '@/components/PnlChart';
import { PositionsTable } from '@/components/PositionsTable';
import { StatTile } from '@/components/StatTile';
import { TokensTable } from '@/components/TokensTable';
import { formatSol, getDashboardData } from '@/lib/data';

export const dynamic = 'force-dynamic';

function Chip({ label, tone }: { label: string; tone: 'neutral' | 'live' | 'halted' }) {
  const color =
    tone === 'live' ? 'var(--delta-bad)' : tone === 'halted' ? 'var(--delta-bad)' : 'var(--ink-secondary)';
  return (
    <span
      className="rounded-full border px-3 py-1 text-xs font-semibold"
      style={{ borderColor: 'var(--border)', color }}
    >
      {label}
    </span>
  );
}

export default async function Page() {
  const data = await getDashboardData();
  const { stats } = data;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <AutoRefresh />

      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">trench observer</h1>
        <Chip
          label={data.mode === 'live' ? '⚠ LIVE MODE' : 'PAPER MODE — simulated fills'}
          tone={data.mode === 'live' ? 'live' : 'neutral'}
        />
        {data.breaker?.tradingHalted ? (
          <span title={data.breaker.haltReason ?? undefined}>
            <Chip label="⏸ circuit breaker: entries halted" tone="halted" />
          </span>
        ) : null}
        <span className="ml-auto text-xs" style={{ color: 'var(--ink-muted)' }}>
          read-only · refreshes every 5s
        </span>
      </header>

      {!data.dbOk ? (
        <div className="card px-4 py-6 text-sm" style={{ color: 'var(--ink-secondary)' }}>
          Database not reachable. Start it and push the schema first:
          <code className="ml-2">npm run db:up && npm run db:push</code>
        </div>
      ) : null}

      {/* The headline: REALIZED P&L over closed trades — never open-position marks. */}
      <section className="card px-6 py-5">
        <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          Realized P&L — closed trades only ({stats.closedCount} closed)
        </div>
        <div
          className="mt-1 text-5xl font-semibold"
          style={{ color: stats.totalRealizedPnl >= 0 ? 'var(--delta-good)' : 'var(--delta-bad)' }}
        >
          {formatSol(stats.totalRealizedPnl)}
        </div>
        {data.breaker ? (
          <div className="mt-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
            session {data.breaker.sessionDate ?? '—'}: {formatSol(data.breaker.sessionRealizedPnl)} realized
          </div>
        ) : null}
      </section>

      {/* Win rate is never shown alone — always alongside these three. */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Win rate" value={`${(stats.winRate * 100).toFixed(1)}%`} hint={`${stats.closedCount} closed`} />
        <StatTile label="Avg win" value={formatSol(stats.avgWin)} tone={stats.avgWin > 0 ? 'good' : 'neutral'} />
        <StatTile label="Avg loss" value={formatSol(stats.avgLoss)} tone={stats.avgLoss < 0 ? 'bad' : 'neutral'} />
        <StatTile label="Max drawdown" value={`${stats.maxDrawdown.toFixed(4)} SOL`} />
      </section>

      <section className="card p-5">
        <h2 className="mb-3 text-sm font-semibold">Cumulative realized P&L (SOL)</h2>
        <PnlChart points={stats.curve.map((p) => ({ t: p.at.getTime(), v: p.cumulativePnl }))} />
      </section>

      <section className="card">
        <h2 className="px-4 pt-4 text-sm font-semibold">Open positions ({data.openPositions.length})</h2>
        <PositionsTable positions={data.openPositions} variant="open" />
      </section>

      <section className="card">
        <h2 className="px-4 pt-4 text-sm font-semibold">Closed positions</h2>
        <PositionsTable positions={data.closedPositions} variant="closed" />
      </section>

      <section className="card">
        <h2 className="px-4 pt-4 text-sm font-semibold">Latest discoveries</h2>
        <TokensTable tokens={data.recentTokens} />
      </section>

      <footer className="pb-6 text-xs" style={{ color: 'var(--ink-muted)' }}>
        Every risk score is an estimate built from public on-chain data — red flags, not guarantees. Paper
        results include modeled slippage and Jupiter platform fees.
      </footer>
    </main>
  );
}
