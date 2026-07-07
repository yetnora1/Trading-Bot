# trench-observer

A personal on-chain monitoring and trading system for Solana memecoin launches.
It watches new pools on **pump.fun**, **Raydium AMM v4**, and **Meteora**, scores
each candidate for rug risk (a 0–100 **risk estimate** with specific red flags —
never a guarantee), tags a setup pattern, and trades **paper-first, live-later**
from a single dedicated wallet. Personal tool, own capital, public on-chain data
only — not a service for other users.

## Hard safety rails (enforced in code, not just documented)

| Rail | Where |
|---|---|
| Paper trading is the default and only mode until explicitly switched | `TRADING_MODE=paper` default; live requires `I_UNDERSTAND_LIVE_TRADING_RISK=true` or the worker **refuses to start** ([shared/src/env.ts](shared/src/env.ts)) |
| Position size hard cap | `MAX_POSITION_SOL` default 0.05; anything above 0.5 SOL is rejected at startup |
| Daily-loss circuit breaker | Halts all new entries once session realized P&L ≤ −20% of bankroll; persisted in the DB so restarts can't reset it ([worker/src/positions/circuit-breaker.ts](worker/src/positions/circuit-breaker.ts)) |
| Secrets never touch code, logs, or git | `.env` was git-ignored in the **first commit**, before any code existed; keys load from env only |
| One wallet, no manipulation | No multi-wallet coordination, no volume/wash tooling, no bundlers — deliberately out of scope (see below) |
| Realized P&L is the headline | The report and dashboard lead with closed-trade P&L; win rate is never shown without avg win, avg loss, and max drawdown |
| Fresh project-only wallet | `npm run wallet:new` generates one; fund it only with what you can fully afford to lose |

## Architecture

```
worker (standalone Node process — never inside request handlers)
  listener/    WS log subscriptions → new-pool/new-mint candidates → DB
  safety/      mint & freeze authority, holder concentration, LP burn,
               Jupiter sell-route probe, optional RugCheck blend → risk score + red flags
  classifier/  rolling price/volume windows → momentum-continuation |
               consolidation-break | unclassified (pluggable registry)
  engine/      SwapExecutor interface → paper (simulated fills) | live (Jupiter, gated)
  positions/   entry, laddered take-profit, stop-loss, trailing runner, circuit breaker
        │
        ▼  (modules talk only through Postgres)
dashboard (Next.js 16, read-only)  ←  prisma  →  PostgreSQL
```

Swappable seams: `RpcProvider` (Helius ⇄ Alchemy ⇄ custom is a .env change),
`SwapExecutor` (paper ⇄ live), `PriceFeed` (DexScreener today), and the setup
detector registry (add a file, register it — listener/safety untouched).

- **Stack:** TypeScript, Node 20+, `@solana/kit` (functional successor to web3.js 1.x), PostgreSQL + Prisma, Next.js + Tailwind.
- **Execution:** Jupiter's public Swap API (free; 0.2% platform fee on ordinary swaps, 1% on pump.fun-routed ones — modeled in paper fills too).
- **RPC:** free tier behind a rate limiter (queue + backoff + burst shedding) — get a real free key from day one; public endpoints are too laggy.

## Setup

1. **Prereqs:** Node 20+, and PostgreSQL — either Docker (`npm run db:up` uses
   [docker-compose.yml](docker-compose.yml)) or a free hosted instance
   (e.g. [Neon](https://neon.tech)); put its URL in `DATABASE_URL`.
2. `npm install`
3. Copy [.env.example](.env.example) to `.env` and fill in at minimum
   `DATABASE_URL` and a free `HELIUS_API_KEY` (or Alchemy).
4. `npm run db:push` — creates the schema.

## The phases — in order, with acceptance gates

**Phase 0 — observe only (start here).**
```
npm run observe
```
Listener + safety + classifier only; no trading code runs. Done when new pools
show up in the DB in real time with a risk score, red flags, and a setup tag.

**Phase 1 — paper trading.**
```
npm run trade        # TRADING_MODE=paper (the default)
```
Simulated entries/exits against the live price feed with modeled slippage and
fees. Run it for **several days**, then pull the realized-P&L report:
```
npm run report
```
Done when you have a multi-day report of closed trades showing win rate, avg
win, avg loss, and max drawdown together — not a snapshot of open positions.

**Phase 2 — dashboard.**
```
npm run dashboard    # http://localhost:3000
```
Read-only: realized P&L headline + equity curve, the win-rate quartet, open and
closed positions, latest discoveries with their red flags.

**Phase 3 — live trading. Only after you have actually reviewed Phase 1's realized results.**
```
npm run wallet:new   # fresh keypair for this project ONLY
```
Fund it with an amount you can fully afford to lose, then set in `.env`:
```
TRADING_MODE=live
I_UNDERSTAND_LIVE_TRADING_RISK=true
WALLET_SECRET_KEY=<from wallet:new>
```
and run `npm run trade`. Start at the smallest workable size. After every live
buy the engine simulates a sell of what it just bought and exits immediately if
that simulation fails.

## Exit logic (configurable in .env)

Laddered take-profit — default sells 25% of the original size at +50%, +100%,
and +200% — then the remaining runner trails the high-water mark by 30%. A 35%
stop-loss covers the whole remainder. One position per token, ever; max 3 open.

## Honest limitations

- Raydium/Meteora extraction uses best-effort instruction-account layouts with
  a token-balance fallback; a program upgrade can shift layouts.
- LP-burn status is only verifiable when the LP mint was captured (Raydium);
  pump.fun tokens have no LP until migration.
- Paper fills model slippage/fees but not queue position, MEV, or failed
  transactions — expect live results to be worse than paper.
- `npm audit` reports a moderate advisory on postcss pinned inside Next's own
  vendored deps (unescaped `</style>` when stringifying untrusted CSS — this
  app never does that). Nothing actionable until Next bumps it.
- Every risk score is an estimate from public data. A clean score means fewer
  red flags found, not safety.

## Explicitly out of scope — do not add

Multi-wallet bundling, volume/wash tooling, sniping or promoting tokens you (or
anyone coordinating with you) created, or anything touching other users' data
or wallets. If a future instruction asks for these, stop and flag it instead of
implementing it.
