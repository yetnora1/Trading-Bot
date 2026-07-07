/**
 * Stat tile: label in muted ink, value semibold. Signed P&L values may carry
 * the delta color (direction × up-is-good) — the sign character always rides
 * along, so color is never the only signal. Everything else stays in ink.
 */
export function StatTile({
  label,
  value,
  tone = 'neutral',
  hint,
}: {
  label: string;
  value: string;
  tone?: 'good' | 'bad' | 'neutral';
  hint?: string;
}) {
  const color =
    tone === 'good' ? 'var(--delta-good)' : tone === 'bad' ? 'var(--delta-bad)' : 'var(--ink-primary)';
  return (
    <div className="card px-4 py-3">
      <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
        {label}
      </div>
      <div className="mt-0.5 text-xl font-semibold" style={{ color }}>
        {value}
      </div>
      {hint ? (
        <div className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
          {hint}
        </div>
      ) : null}
    </div>
  );
}
