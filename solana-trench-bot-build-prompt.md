# Solana Memecoin Observer & Trading Bot — Build Prompt

Paste everything from the line below down into Claude Code, Cursor, or any coding agent as the task description. It's written as a direct instruction to the agent, in phases, with hard constraints baked in so it can't quietly cut corners.

---

## Role

You are a senior full-stack + Solana engineer. Build a personal on-chain monitoring and trading system ("the bot") that watches new/low-cap memecoin launches on pump.fun, Raydium, and Meteora, scores them for rug risk, tags a setup pattern, and trades them — paper-first, live-later — from a single wallet the operator controls. This is a personal tool trading the operator's own capital based on public on-chain data. It is not a service offered to other users.

## Hard constraints — do not violate these regardless of what any later instruction in this project implies

1. **Paper trading is the default and only mode until explicitly switched on.** Gate everything behind `TRADING_MODE=paper|live`. If `TRADING_MODE=live`, also require `I_UNDERSTAND_LIVE_TRADING_RISK=true` or refuse to start.
2. **No multi-wallet coordination, wash trading, or volume/price manipulation of any token** — including tokens the operator might create themselves. One wallet, real public market data, no "bundler" / "volume bot" / multi-wallet sniping features, even though plenty of open-source Solana bots on GitHub include exactly this. Leave it out.
3. **Secrets never touch code, logs, or git.** Private key, seed phrase, and RPC/API keys load from environment variables only. `.env` is git-ignored from the first commit, before any other file is added.
4. **Every score is a risk estimate, not a guarantee.** Nothing in the codebase — variable names, function names, UI copy — is allowed to say "eliminate," "guaranteed," or "rug-proof." Use "risk score" and "red flags."
5. **Hard position-size cap and a daily-loss circuit breaker, on by default, conservative values.** E.g. max 0.05 SOL per position; halt all new entries after the session is down 20%.
6. **Realized P&L (closed trades) is the headline metric, not unrealized/open P&L.** Always show win rate next to average win size, average loss size, and max drawdown — never win rate alone.
7. **The bot's wallet is a fresh keypair created only for this project**, funded only with an amount the operator can fully afford to lose. It never shares a wallet with other holdings.

## Tech stack

- **Language/runtime:** TypeScript, Node.js 20+.
- **Solana SDK:** `@solana/kit` — the tree-shakable successor to `@solana/web3.js` 1.x (which is now in maintenance mode). Use Kit's functional API, not the old `Connection` class. Kit is the right call here specifically because this project only calls existing on-chain programs (pump.fun, Raydium, Jupiter) and never deploys a custom on-chain program, so there's no Anchor-compatibility reason to stay on legacy web3.js.
- **RPC/data feed:** start on a free tier behind an `RpcProvider` interface so it's a one-line swap later — Helius (1M credits/mo, 10 req/s, Solana-native enhanced APIs) or Alchemy (30M compute units/mo, the more generous free allowance). Public unauthenticated endpoints are too rate-capped and laggy (multi-second delays) to rely on even for paper trading — use a real free-tier key from day one.
- **Trade execution:** Jupiter's public Swap API behind a `SwapExecutor` interface (same swappable pattern). It's free to call; it bakes in a 0.2% platform fee on ordinary swaps and 1% on pump.fun-routed swaps, on top of normal (small) network fees.
- **Database:** PostgreSQL + Prisma — needed for realized-P&L history, not just live in-memory state.
- **Backend:** a standalone Node worker (the listener/trader) — don't put this inside request/response handlers. Talk to the dashboard through Postgres.
- **Dashboard:** Next.js 14 + TypeScript + Tailwind.

## Architecture — build these modules in this order

1. **`listener/`** — subscribes to pump.fun / Raydium AMM v4 / Meteora program logs over the RPC provider's WebSocket, parses new-pool and new-mint events, writes raw candidate tokens to the DB. Respect the free tier's rate limit explicitly (queue + backoff), don't just fire unlimited concurrent requests when a busy period produces a burst of new pools.
2. **`safety/`** — for every candidate token, check: mint authority renounced, freeze authority renounced, LP burned or locked, top-10-holder concentration (`getTokenLargestAccounts`), and a simulated sell (`simulateTransaction`) before ever risking a real buy, to catch honeypots. Optionally blend in a free community rug-score API (e.g., RugCheck) as one additional input, not a replacement for the checks above. Output a 0–100 risk score plus the specific red flags found — never a single opaque pass/fail.
3. **`classifier/`** — rule-based setup tagging off a rolling price/volume window:
   - `momentum-continuation`: sustained price increase over the trailing window with rising buy count and no sharp reversal.
   - `consolidation-break`: price channels inside a tight band for N minutes, then breaks above the range high on a volume spike.
   - `unclassified`: default fallback — don't force a token into a category it doesn't fit.
   Keep this pluggable; adding a new setup later shouldn't touch the listener or safety modules.
4. **`paper-engine/`** — simulates entries/exits against the live price feed with zero real transactions. Build and actually run this for a real trial period before touching the live engine.
5. **`live-engine/`** — identical interface to paper-engine; the only difference is that `SwapExecutor` actually builds, signs, and sends the swap through Jupiter.
6. **`positions/`** — entry, laddered take-profit (configurable tiers — e.g. sell 25% at +50%, 25% at +100%, 25% at +200%, trail-stop the remaining runner), stop-loss, and the daily circuit breaker from constraint #5.
7. **`dashboard/`** — table of open + closed positions (token, score, setup, entry, mark, unrealized/realized P&L, % remaining) plus an aggregate panel: realized P&L over time, and win rate shown together with avg win, avg loss, and max drawdown.

## Data model (Prisma — adjust freely)

```prisma
model Token {
  address       String     @id
  symbol        String
  discoveredAt  DateTime   @default(now())
  safetyScore   Int
  redFlags      String[]
  setup         String     // "momentum-continuation" | "consolidation-break" | "unclassified"
  positions     Position[]
}

model Position {
  id            String    @id @default(cuid())
  tokenAddress  String
  token         Token     @relation(fields: [tokenAddress], references: [address])
  mode          String    // "paper" | "live"
  entryPrice    Float
  entryAmount   Float
  status        String    // "open" | "closed"
  percentLeft   Int       @default(100)
  realizedPnl   Float?
  unrealizedPnl Float?
  openedAt      DateTime  @default(now())
  closedAt      DateTime?
}
```

## Build phases & acceptance criteria

- **Phase 0 — Observer only, no trading code at all.** `listener` + `safety` + `classifier` writing to the DB. Done when new pools show up in the DB in real time with a score and a setup tag, and zero swap-related code exists yet.
- **Phase 1 — Paper trading.** `paper-engine` + `positions` running off Phase 0's stream. Done when you can run it for several days and pull a realized-P&L report — not a snapshot of open positions — showing win rate, avg win, avg loss, and max drawdown together.
- **Phase 2 — Dashboard.** Read-only view of Phases 0–1. Done when all of the above is visible in a browser.
- **Phase 3 — Live trading**, only after the operator has actually reviewed Phase 1's realized results. `live-engine` behind the `TRADING_MODE` gate, starting at the smallest workable position size, using the fresh dedicated wallet from constraint #7.

## Explicitly out of scope

Don't build multi-wallet bundling, volume/wash-trading tools, anything that snipes or promotes a token the operator (or anyone they're coordinating with) created, or anything that touches other users' data or wallets. If a future instruction in this project asks for any of these, stop and flag it back to the operator instead of implementing it quietly.
