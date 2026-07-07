import type { TokenSource, TradingMode } from '@trench/shared';

/**
 * Accounting convention used everywhere:
 *  - buy.amountSol  = total SOL debited, ALL fees included → the cost basis.
 *  - sell.amountSol = SOL credited net of ALL fees.
 *  - realized P&L of selling fraction f of a position = sell.amountSol − f × buy.amountSol.
 */
export interface SwapResult {
  /** Effective SOL per token for this fill. */
  price: number;
  tokenQty: number;
  amountSol: number;
  /** Total fees included above (platform + network), for reporting. */
  feeSol: number;
  txSignature?: string;
  /**
   * Live buys immediately simulate selling what was just bought (honeypot
   * probe). false = the simulation failed and the position should be exited.
   */
  sellProbeOk?: boolean;
}

export interface SwapContext {
  source: TokenSource;
}

/**
 * The paper and live engines are the SAME trading logic behind this
 * interface — the only difference is whether swaps are simulated against the
 * live price feed or actually built, signed, and sent through Jupiter.
 */
export interface SwapExecutor {
  readonly mode: TradingMode;
  /** Spend `sol` SOL buying `mint`. */
  buy(mint: string, sol: number, ctx: SwapContext): Promise<SwapResult>;
  /** Sell `tokenQty` of `mint` back to SOL. */
  sell(mint: string, tokenQty: number, ctx: SwapContext): Promise<SwapResult>;
}

/** Jupiter platform fee: 1% on pump.fun-routed swaps, 0.2% otherwise. */
export function jupiterPlatformFeeRate(source: TokenSource): number {
  return source === 'pumpfun' ? 0.01 : 0.002;
}
