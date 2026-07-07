import type { RedFlag } from '@trench/shared';
import type { JupiterClient } from '../../jupiter/client';
import { LAMPORTS_PER_SOL, WSOL_MINT } from '../../solana/programs';

/** Probe size for route checks — 0.01 SOL, never sent anywhere. */
const PROBE_LAMPORTS = BigInt(LAMPORTS_PER_SOL / 100);

/**
 * Quote-based honeypot signal: ask Jupiter to price a small buy, then price
 * selling exactly what that buy would return. No sell route, or a brutal
 * round-trip cost, are classic can't-get-out patterns. (The live engine
 * additionally runs a real simulateTransaction sell probe after any buy.)
 */
export async function checkSellRoute(mint: string, jupiter: JupiterClient): Promise<RedFlag[]> {
  const flags: RedFlag[] = [];

  const buyQuote = await jupiter.quote(WSOL_MINT, mint, PROBE_LAMPORTS);
  if (!buyQuote) {
    flags.push({
      code: 'no-buy-route',
      detail: 'Jupiter finds no route to buy this token yet',
      weight: 15,
    });
    return flags;
  }

  const sellQuote = await jupiter.quote(mint, WSOL_MINT, BigInt(buyQuote.outAmount));
  if (!sellQuote) {
    flags.push({
      code: 'no-sell-route',
      detail: 'token can be bought but Jupiter finds NO route to sell it back',
      weight: 40,
    });
    return flags;
  }

  const returned = Number(sellQuote.outAmount) / Number(PROBE_LAMPORTS);
  const lossPct = (1 - returned) * 100;
  if (lossPct > 30) {
    flags.push({
      code: 'high-round-trip-cost',
      detail: `a 0.01 SOL round trip loses ${lossPct.toFixed(1)}% to fees/impact`,
      weight: 25,
    });
  }
  return flags;
}
