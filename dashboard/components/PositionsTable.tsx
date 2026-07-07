import { formatPrice, formatSol, formatWhen, type PositionWithToken } from '@/lib/data';

function PnlCell({ v }: { v: number }) {
  return (
    <td
      className="tnum px-3 py-2 text-right font-medium"
      style={{ color: v >= 0 ? 'var(--delta-good)' : 'var(--delta-bad)' }}
    >
      {formatSol(v)}
    </td>
  );
}

/** Open or closed positions. Every value shown here is also what the report CLI prints. */
export function PositionsTable({
  positions,
  variant,
}: {
  positions: PositionWithToken[];
  variant: 'open' | 'closed';
}) {
  if (positions.length === 0) {
    return (
      <div className="px-4 py-6 text-sm" style={{ color: 'var(--ink-muted)' }}>
        {variant === 'open' ? 'No open positions.' : 'No closed positions yet.'}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs" style={{ color: 'var(--ink-muted)' }}>
            <th className="px-3 py-2 font-medium">Token</th>
            <th className="px-3 py-2 font-medium">Setup</th>
            <th className="px-3 py-2 text-right font-medium">Risk score</th>
            <th className="px-3 py-2 text-right font-medium">Entry</th>
            <th className="px-3 py-2 text-right font-medium">{variant === 'open' ? 'Mark' : 'Last fill'}</th>
            <th className="px-3 py-2 text-right font-medium">% left</th>
            <th className="px-3 py-2 text-right font-medium">
              {variant === 'open' ? 'Unrealized P&L' : 'Realized P&L'}
            </th>
            <th className="px-3 py-2 text-right font-medium">{variant === 'open' ? 'Opened' : 'Closed'}</th>
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => (
            <tr key={p.id} className="border-t" style={{ borderColor: 'var(--border)' }}>
              <td className="px-3 py-2">
                <span className="font-medium">{p.token.symbol}</span>{' '}
                <span className="text-xs" style={{ color: 'var(--ink-muted)' }} title={p.token.address}>
                  {p.token.address.slice(0, 4)}…{p.token.address.slice(-4)}
                </span>
              </td>
              <td className="px-3 py-2" style={{ color: 'var(--ink-secondary)' }}>
                {p.token.setup}
              </td>
              <td
                className="tnum px-3 py-2 text-right"
                title={p.token.redFlags.length > 0 ? p.token.redFlags.join('\n') : 'no red flags recorded'}
              >
                {p.token.riskScore ?? '—'}
                <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                  {' '}
                  ({p.token.redFlags.length} flags)
                </span>
              </td>
              <td className="tnum px-3 py-2 text-right">{formatPrice(p.entryPrice)}</td>
              <td className="tnum px-3 py-2 text-right">{formatPrice(p.lastMark)}</td>
              <td className="tnum px-3 py-2 text-right">{p.percentLeft.toFixed(0)}%</td>
              <PnlCell v={variant === 'open' ? p.unrealizedPnl : p.realizedPnl} />
              <td className="tnum px-3 py-2 text-right" style={{ color: 'var(--ink-secondary)' }}>
                {formatWhen(variant === 'open' ? p.openedAt : p.closedAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
