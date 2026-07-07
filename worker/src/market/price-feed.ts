import { WSOL_MINT } from '../solana/programs';
import { RateLimiter } from '../solana/rate-limiter';

/** One sampled market snapshot for a token. */
export interface PricePoint {
  at: number;
  priceUsd: number;
  /** SOL per token when derivable, else null. */
  priceSol: number | null;
  volM5Usd: number;
  buysM5: number;
  sellsM5: number;
  liquidityUsd: number | null;
  symbol?: string;
  name?: string;
}

/**
 * Swappable market-data source — the classifier, paper engine, and position
 * marks all consume this interface, so replacing DexScreener with something
 * else later touches exactly one file.
 */
export interface PriceFeed {
  getPrice(mint: string): Promise<PricePoint | null>;
  getSolUsd(): Promise<number | null>;
}

interface DexPair {
  chainId: string;
  priceUsd?: string;
  priceNative?: string;
  quoteToken?: { symbol?: string; address?: string };
  baseToken?: { symbol?: string; name?: string };
  volume?: { m5?: number };
  txns?: { m5?: { buys?: number; sells?: number } };
  liquidity?: { usd?: number };
}

const DEX_BASE = 'https://api.dexscreener.com/latest/dex/tokens';

/** DexScreener free API (rate limit ~300 req/min — we stay well under). */
export class DexScreenerFeed implements PriceFeed {
  private readonly limiter = new RateLimiter(4);
  private solUsdCache: { at: number; value: number } | null = null;

  private async fetchPairs(mint: string): Promise<DexPair[]> {
    const res = await this.limiter.schedule(() =>
      fetch(`${DEX_BASE}/${mint}`, { signal: AbortSignal.timeout(8000) }),
    );
    if (!res.ok) throw new Error(`dexscreener ${res.status}`);
    const json = (await res.json()) as { pairs?: DexPair[] | null };
    return (json.pairs ?? []).filter((p) => p.chainId === 'solana');
  }

  async getPrice(mint: string): Promise<PricePoint | null> {
    let pairs: DexPair[];
    try {
      pairs = await this.fetchPairs(mint);
    } catch {
      return null;
    }
    if (pairs.length === 0) return null;

    // Deepest pool is the most honest price source.
    const pair = pairs.reduce((best, p) =>
      (p.liquidity?.usd ?? 0) > (best.liquidity?.usd ?? 0) ? p : best,
    );
    const priceUsd = Number(pair.priceUsd);
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;

    let priceSol: number | null = null;
    const quote = pair.quoteToken?.symbol?.toUpperCase();
    if ((quote === 'SOL' || quote === 'WSOL') && pair.priceNative) {
      priceSol = Number(pair.priceNative) || null;
    } else {
      const solUsd = await this.getSolUsd();
      if (solUsd) priceSol = priceUsd / solUsd;
    }

    return {
      at: Date.now(),
      priceUsd,
      priceSol,
      volM5Usd: pair.volume?.m5 ?? 0,
      buysM5: pair.txns?.m5?.buys ?? 0,
      sellsM5: pair.txns?.m5?.sells ?? 0,
      liquidityUsd: pair.liquidity?.usd ?? null,
      symbol: pair.baseToken?.symbol,
      name: pair.baseToken?.name,
    };
  }

  async getSolUsd(): Promise<number | null> {
    if (this.solUsdCache && Date.now() - this.solUsdCache.at < 60_000) {
      return this.solUsdCache.value;
    }
    try {
      const pairs = await this.fetchPairs(WSOL_MINT);
      const usd = pairs
        .map((p) => Number(p.priceUsd))
        .find((v) => Number.isFinite(v) && v > 0);
      if (!usd) return this.solUsdCache?.value ?? null;
      this.solUsdCache = { at: Date.now(), value: usd };
      return usd;
    } catch {
      return this.solUsdCache?.value ?? null;
    }
  }
}
