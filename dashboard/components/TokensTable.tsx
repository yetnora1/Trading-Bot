import { formatWhen, type TokenRow } from '@/lib/data';

/** Latest discoveries from the listener with their risk estimates and setup tags. */
export function TokensTable({ tokens }: { tokens: TokenRow[] }) {
  if (tokens.length === 0) {
    return (
      <div className="px-4 py-6 text-sm" style={{ color: 'var(--ink-muted)' }}>
        Nothing discovered yet — start the worker: npm run observe
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs" style={{ color: 'var(--ink-muted)' }}>
            <th className="px-3 py-2 font-medium">Token</th>
            <th className="px-3 py-2 font-medium">Source</th>
            <th className="px-3 py-2 font-medium">Status</th>
            <th className="px-3 py-2 text-right font-medium">Risk score</th>
            <th className="px-3 py-2 font-medium">Red flags</th>
            <th className="px-3 py-2 font-medium">Setup</th>
            <th className="px-3 py-2 text-right font-medium">Liquidity</th>
            <th className="px-3 py-2 text-right font-medium">Discovered</th>
          </tr>
        </thead>
        <tbody>
          {tokens.map((t) => (
            <tr key={t.address} className="border-t" style={{ borderColor: 'var(--border)' }}>
              <td className="px-3 py-2">
                <span className="font-medium">{t.symbol}</span>{' '}
                <span className="text-xs" style={{ color: 'var(--ink-muted)' }} title={t.address}>
                  {t.address.slice(0, 4)}…{t.address.slice(-4)}
                </span>
              </td>
              <td className="px-3 py-2" style={{ color: 'var(--ink-secondary)' }}>
                {t.source}
              </td>
              <td className="px-3 py-2" style={{ color: 'var(--ink-secondary)' }}>
                {t.status}
              </td>
              <td className="tnum px-3 py-2 text-right">{t.riskScore ?? 'pending'}</td>
              <td
                className="max-w-56 truncate px-3 py-2 text-xs"
                style={{ color: 'var(--ink-secondary)' }}
                title={t.redFlags.join('\n')}
              >
                {t.redFlags.length === 0 ? '—' : `${t.redFlags.length}: ${t.redFlags.join('; ')}`}
              </td>
              <td className="px-3 py-2" style={{ color: 'var(--ink-secondary)' }}>
                {t.setup}
              </td>
              <td className="tnum px-3 py-2 text-right">
                {t.liquidityUsd != null ? `$${Math.round(t.liquidityUsd).toLocaleString('en-US')}` : '—'}
              </td>
              <td className="tnum px-3 py-2 text-right" style={{ color: 'var(--ink-secondary)' }}>
                {formatWhen(t.discoveredAt)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
