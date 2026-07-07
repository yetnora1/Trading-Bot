'use client';

import { useMemo, useRef, useState } from 'react';

export interface PnlPoint {
  /** ms epoch of the close */
  t: number;
  /** cumulative realized P&L in SOL */
  v: number;
}

const W = 720;
const H = 260;
const PAD = { l: 56, r: 88, t: 16, b: 28 };

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 0.5) ?? mag * 10;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step / 1000; v += step) {
    ticks.push(Number(v.toFixed(10)));
  }
  return ticks;
}

const fmtSol = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(3)}`;

function fmtWhen(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Cumulative realized P&L over time. Single series — the card title names it,
 * so there is no legend. 2px line in the series hue, ~10% area wash to the
 * zero baseline, 9px end-dot with a 2px surface ring, hairline solid grid,
 * one axis. Crosshair + tooltip on hover and keyboard (←/→), value first.
 */
export function PnlChart({ points }: { points: PnlPoint[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);

  const geom = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0]!.t;
    const t1 = points[points.length - 1]!.t;
    const vs = points.map((p) => p.v);
    const vMin = Math.min(0, ...vs);
    const vMax = Math.max(0, ...vs);
    const padV = (vMax - vMin || 1) * 0.08;
    const yMin = vMin - padV;
    const yMax = vMax + padV;
    const x = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + ((yMax - v) / (yMax - yMin)) * (H - PAD.t - PAD.b);
    const ticks = niceTicks(yMin, yMax);
    const xy = points.map((p) => [x(p.t), y(p.v)] as const);
    const line = xy.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    const area = `${line} L${xy[xy.length - 1]![0].toFixed(1)},${y(0).toFixed(1)} L${xy[0]![0].toFixed(1)},${y(0).toFixed(1)} Z`;
    return { x, y, ticks, xy, line, area, zeroY: y(0), t0, t1 };
  }, [points]);

  if (!geom) {
    return (
      <div className="flex h-40 items-center justify-center text-sm" style={{ color: 'var(--ink-muted)' }}>
        No closed trades yet — cumulative realized P&L appears here once positions close.
      </div>
    );
  }

  const { ticks, xy, line, area, zeroY } = geom;
  const last = points[points.length - 1]!;
  const lastXY = xy[xy.length - 1]!;

  function pick(clientX: number): void {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestDist = Infinity;
    xy.forEach(([x], i) => {
      const d = Math.abs(x - px);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    setActive(best);
  }

  function onKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'ArrowRight') {
      setActive((a) => Math.min((a ?? points.length - 1) + 1, points.length - 1));
      e.preventDefault();
    } else if (e.key === 'ArrowLeft') {
      setActive((a) => Math.max((a ?? points.length - 1) - 1, 0));
      e.preventDefault();
    } else if (e.key === 'Escape') {
      setActive(null);
    }
  }

  const act = active != null ? points[active] : undefined;
  const actXY = active != null ? xy[active] : undefined;
  const tooltipLeftPct = actXY ? Math.min(84, Math.max(2, (actXY[0] / W) * 100)) : 0;

  return (
    <div
      ref={wrapRef}
      className="relative w-full outline-none"
      tabIndex={0}
      role="img"
      aria-label={`Cumulative realized P&L, ${points.length} closes, currently ${fmtSol(last.v)} SOL`}
      onKeyDown={onKeyDown}
      onPointerMove={(e) => pick(e.clientX)}
      onPointerLeave={() => setActive(null)}
    >
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full">
        {/* hairline grid, solid, recessive */}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={PAD.l}
              x2={W - PAD.r}
              y1={geom.y(t)}
              y2={geom.y(t)}
              stroke="var(--grid)"
              strokeWidth={1}
            />
            <text
              x={PAD.l - 8}
              y={geom.y(t) + 3.5}
              textAnchor="end"
              fontSize={11}
              className="tnum"
              fill="var(--ink-muted)"
            >
              {fmtSol(t)}
            </text>
          </g>
        ))}
        {/* zero baseline, one step above grid */}
        <line x1={PAD.l} x2={W - PAD.r} y1={zeroY} y2={zeroY} stroke="var(--axis)" strokeWidth={1} />

        {/* x extent labels */}
        <text x={PAD.l} y={H - 8} fontSize={11} className="tnum" fill="var(--ink-muted)">
          {fmtWhen(geom.t0)}
        </text>
        <text x={W - PAD.r} y={H - 8} textAnchor="end" fontSize={11} className="tnum" fill="var(--ink-muted)">
          {fmtWhen(geom.t1)}
        </text>

        {/* area wash + 2px line */}
        <path d={area} fill="var(--series-1)" opacity={0.1} />
        <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

        {/* crosshair */}
        {actXY ? (
          <g>
            <line x1={actXY[0]} x2={actXY[0]} y1={PAD.t} y2={H - PAD.b} stroke="var(--axis)" strokeWidth={1} />
            <circle cx={actXY[0]} cy={actXY[1]} r={4.5} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} />
          </g>
        ) : null}

        {/* end marker with surface ring + end label in ink (not series color) */}
        <circle cx={lastXY[0]} cy={lastXY[1]} r={4.5} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} />
        <text
          x={lastXY[0] + 10}
          y={lastXY[1] + 4}
          fontSize={12}
          fontWeight={600}
          fill="var(--ink-primary)"
        >
          {fmtSol(last.v)} SOL
        </text>
      </svg>

      {act && actXY ? (
        <div
          className="pointer-events-none absolute top-2 rounded-md px-3 py-2 text-xs shadow-sm"
          style={{
            left: `${tooltipLeftPct}%`,
            background: 'var(--surface-1)',
            border: '1px solid var(--border)',
          }}
        >
          <div className="flex items-center gap-2">
            <span aria-hidden style={{ display: 'inline-block', width: 12, height: 2, background: 'var(--series-1)' }} />
            <span className="text-sm font-semibold" style={{ color: 'var(--ink-primary)' }}>
              {fmtSol(act.v)} SOL
            </span>
          </div>
          <div style={{ color: 'var(--ink-muted)' }}>{fmtWhen(act.t)}</div>
        </div>
      ) : null}
    </div>
  );
}
