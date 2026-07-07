import type { AppConfig } from '@trench/shared';
import type { PriceFeed } from '../market/price-feed';
import { jupiterPlatformFeeRate, type SwapContext, type SwapExecutor, type SwapResult } from './types';

/**
 * Simulates fills against the live price feed. Zero transactions are built,
 * signed, or sent — there is no wallet and no RPC write path in this class.
 * Slippage is applied adversely and Jupiter's platform fee is modeled so
 * paper results don't flatter the strategy.
 */
export class PaperSwapExecutor implements SwapExecutor {
  readonly mode = 'paper' as const;

  constructor(
    private readonly feed: PriceFeed,
    private readonly cfg: AppConfig,
  ) {}

  private async marketPriceSol(mint: string): Promise<number> {
    const point = await this.feed.getPrice(mint);
    if (!point?.priceSol || point.priceSol <= 0) {
      throw new Error(`no live price for ${mint} — paper fill refused`);
    }
    return point.priceSol;
  }

  async buy(mint: string, sol: number, ctx: SwapContext): Promise<SwapResult> {
    const market = await this.marketPriceSol(mint);
    const slip = this.cfg.paper.slippageBps / 10_000;
    const fillPrice = market * (1 + slip);
    const platformFee = sol * jupiterPlatformFeeRate(ctx.source);
    const networkFee = this.cfg.paper.networkFeeSol;
    const tokenQty = (sol - platformFee) / fillPrice;
    return {
      price: fillPrice,
      tokenQty,
      amountSol: sol + networkFee, // total debited = cost basis
      feeSol: platformFee + networkFee,
      sellProbeOk: true, // paper mode's probe is the safety module's quote check
    };
  }

  async sell(mint: string, tokenQty: number, ctx: SwapContext): Promise<SwapResult> {
    const market = await this.marketPriceSol(mint);
    const slip = this.cfg.paper.slippageBps / 10_000;
    const fillPrice = market * (1 - slip);
    const gross = tokenQty * fillPrice;
    const platformFee = gross * jupiterPlatformFeeRate(ctx.source);
    const networkFee = this.cfg.paper.networkFeeSol;
    return {
      price: fillPrice,
      tokenQty,
      amountSol: Math.max(0, gross - platformFee - networkFee), // net credited
      feeSol: platformFee + networkFee,
    };
  }
}
