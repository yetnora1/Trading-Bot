import { createLogger, prisma, type AppConfig, type TokenSource } from '@trench/shared';
import type { SwapExecutor } from '../engine/types';
import type { CircuitBreaker } from './circuit-breaker';

const log = createLogger('positions');

interface TokenForEntry {
  address: string;
  symbol: string;
  source: string;
}

/**
 * Owns the lifecycle of every position: entry, laddered take-profits,
 * stop-loss, trailing stop on the runner, and honest realized-P&L
 * bookkeeping. Identical for paper and live — the executor decides whether
 * fills are simulated or real.
 */
export class PositionManager {
  constructor(
    private readonly executor: SwapExecutor,
    private readonly breaker: CircuitBreaker,
    private readonly cfg: AppConfig,
  ) {}

  async openPosition(token: TokenForEntry): Promise<void> {
    // Defense in depth — the trader checks this too, but a position must
    // never open past the breaker no matter who calls us.
    const gate = await this.breaker.canOpen();
    if (!gate.ok) {
      log.info({ mint: token.address, reason: gate.reason }, 'entry blocked by circuit breaker');
      return;
    }

    const sizeSol = this.cfg.limits.maxPositionSol;
    const ctx = { source: token.source as TokenSource };

    let fill;
    try {
      fill = await this.executor.buy(token.address, sizeSol, ctx);
    } catch (error) {
      log.warn({ mint: token.address, error: String(error) }, 'entry failed at execution');
      return;
    }

    const position = await prisma.position.create({
      data: {
        tokenAddress: token.address,
        mode: this.executor.mode,
        entryPrice: fill.price,
        entryAmount: fill.amountSol,
        tokenQty: fill.tokenQty,
        stopPrice: fill.price * (1 - this.cfg.exits.stopLossPct / 100),
        highWater: fill.price,
        lastMark: fill.price,
        trades: {
          create: {
            side: 'buy',
            reason: 'entry',
            price: fill.price,
            amountSol: fill.amountSol,
            tokenQty: fill.tokenQty,
            feeSol: fill.feeSol,
            txSignature: fill.txSignature,
          },
        },
      },
    });

    log.info(
      { mint: token.address, symbol: token.symbol, mode: this.executor.mode, sizeSol, price: fill.price },
      'position opened',
    );

    if (fill.sellProbeOk === false) {
      log.error({ mint: token.address }, 'sell probe failed after entry — exiting immediately');
      await prisma.token.update({
        where: { address: token.address },
        data: {
          riskScore: 100,
          redFlags: { push: 'sell-simulation-failed: post-buy sell simulation failed — treated as a honeypot signal' },
        },
      });
      await this.exitByPositionId(position.id, 'honeypot-exit');
    }
  }

  /**
   * Apply exit rules for one fresh price. At most one action per call — the
   * next tick re-evaluates against updated state, which keeps partial-fill
   * bookkeeping simple and race-free.
   */
  async onMark(positionId: string, priceSol: number): Promise<void> {
    const pos = await prisma.position.findUnique({
      where: { id: positionId },
      include: { trades: true, token: true },
    });
    if (!pos || pos.status !== 'open' || pos.percentLeft <= 0) return;

    if (pos.stopPrice != null && priceSol <= pos.stopPrice) {
      await this.sellFraction(pos, pos.percentLeft, 'stop-loss');
      return;
    }

    const done = new Set(pos.trades.filter((t) => t.side === 'sell').map((t) => t.reason));
    const ladder = this.cfg.exits.ladder;
    for (let i = 0; i < ladder.length; i++) {
      const tier = ladder[i]!;
      const reason = `tp${i + 1}`;
      if (done.has(reason)) continue;
      if (priceSol >= pos.entryPrice * (1 + tier.gainPct / 100)) {
        await this.sellFraction(pos, tier.sellPct, reason);
        return;
      }
      break; // tiers fire in order; if this one hasn't hit, higher ones can't have
    }

    const highWater = Math.max(pos.highWater ?? pos.entryPrice, priceSol);
    const allTiersDone = ladder.every((_, i) => done.has(`tp${i + 1}`));
    if (allTiersDone && priceSol <= highWater * (1 - this.cfg.exits.trailingStopPct / 100)) {
      await this.sellFraction(pos, pos.percentLeft, 'trailing-stop');
      return;
    }

    const remainingCost = pos.entryAmount * (pos.percentLeft / 100);
    const remainingQty = pos.tokenQty * (pos.percentLeft / 100);
    await prisma.position.update({
      where: { id: pos.id },
      data: {
        lastMark: priceSol,
        highWater,
        unrealizedPnl: remainingQty * priceSol - remainingCost,
      },
    });
  }

  private async exitByPositionId(positionId: string, reason: string): Promise<void> {
    const pos = await prisma.position.findUnique({
      where: { id: positionId },
      include: { trades: true, token: true },
    });
    if (pos && pos.status === 'open' && pos.percentLeft > 0) {
      await this.sellFraction(pos, pos.percentLeft, reason);
    }
  }

  private async sellFraction(
    pos: { id: string; tokenAddress: string; tokenQty: number; entryAmount: number; percentLeft: number; realizedPnl: number; token: { source: string; symbol: string } },
    pctOfOriginal: number,
    reason: string,
  ): Promise<void> {
    const pct = Math.min(pctOfOriginal, pos.percentLeft);
    if (pct <= 0) return;
    const qty = pos.tokenQty * (pct / 100);

    let fill;
    try {
      fill = await this.executor.sell(pos.tokenAddress, qty, { source: pos.token.source as TokenSource });
    } catch (error) {
      // Position stays open with its current state; next tick retries.
      log.warn({ mint: pos.tokenAddress, reason, error: String(error) }, 'sell failed — will retry on next mark');
      return;
    }

    const realizedDelta = fill.amountSol - pos.entryAmount * (pct / 100);
    const newPercentLeft = Math.max(0, pos.percentLeft - pct);
    const closed = newPercentLeft <= 0.01;

    await prisma.$transaction([
      prisma.trade.create({
        data: {
          positionId: pos.id,
          side: 'sell',
          reason,
          price: fill.price,
          amountSol: fill.amountSol,
          tokenQty: fill.tokenQty,
          feeSol: fill.feeSol,
          txSignature: fill.txSignature,
        },
      }),
      prisma.position.update({
        where: { id: pos.id },
        data: {
          percentLeft: closed ? 0 : newPercentLeft,
          realizedPnl: pos.realizedPnl + realizedDelta,
          lastMark: fill.price,
          ...(closed ? { status: 'closed', closedAt: new Date(), unrealizedPnl: 0 } : {}),
        },
      }),
    ]);

    await this.breaker.recordRealized(realizedDelta);

    log.info(
      {
        symbol: pos.token.symbol,
        reason,
        soldPct: pct,
        realizedDeltaSol: Number(realizedDelta.toFixed(6)),
        positionClosed: closed,
        totalRealizedSol: Number((pos.realizedPnl + realizedDelta).toFixed(6)),
      },
      closed ? 'position closed' : 'partial exit',
    );
  }
}
