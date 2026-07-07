import { createLogger, prisma, type AppConfig } from '@trench/shared';

const log = createLogger('circuit-breaker');

/**
 * Daily-loss circuit breaker — on by default, tracked in the DB so a restart
 * can't reset it and the dashboard can display it. Once the session's
 * REALIZED P&L breaches −DAILY_LOSS_HALT_PCT% of the session bankroll, no
 * new entries open until the next UTC day. Existing positions still manage
 * their exits.
 */
export class CircuitBreaker {
  constructor(private readonly cfg: AppConfig) {}

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private async ensureSession() {
    const today = this.today();
    let state = await prisma.botState.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1, sessionDate: today },
    });
    if (state.sessionDate !== today) {
      state = await prisma.botState.update({
        where: { id: 1 },
        data: { sessionDate: today, sessionRealizedPnl: 0, tradingHalted: false, haltReason: null },
      });
      log.info({ sessionDate: today }, 'new UTC session — circuit breaker reset');
    }
    return state;
  }

  async canOpen(): Promise<{ ok: boolean; reason?: string }> {
    const state = await this.ensureSession();
    if (state.tradingHalted) return { ok: false, reason: state.haltReason ?? 'trading halted' };
    return { ok: true };
  }

  /** Record a realized P&L delta and trip the breaker if the limit is hit. */
  async recordRealized(pnlSol: number): Promise<void> {
    const state = await this.ensureSession();
    const total = state.sessionRealizedPnl + pnlSol;
    const limit = -(this.cfg.limits.dailyLossHaltPct / 100) * this.cfg.limits.sessionBankrollSol;
    const tripped = total <= limit && !state.tradingHalted;

    await prisma.botState.update({
      where: { id: 1 },
      data: {
        sessionRealizedPnl: total,
        ...(tripped
          ? {
              tradingHalted: true,
              haltReason:
                `session realized P&L ${total.toFixed(4)} SOL breached the ` +
                `${this.cfg.limits.dailyLossHaltPct}% daily-loss limit — no new entries until the next UTC day`,
            }
          : {}),
      },
    });

    if (tripped) {
      log.warn({ sessionRealizedPnl: total, limit }, 'CIRCUIT BREAKER TRIPPED — new entries halted for the session');
    }
  }
}
