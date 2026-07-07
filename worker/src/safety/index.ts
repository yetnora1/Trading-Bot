import type { AppConfig, RedFlag, RiskAssessment } from '@trench/shared';
import type { JupiterClient } from '../jupiter/client';
import type { PriceFeed } from '../market/price-feed';
import type { RpcProvider } from '../solana/rpc';
import { fetchHolderStats } from './checks/holders';
import { lpBurnedPct } from './checks/lp';
import { fetchMintInfo } from './checks/mint-account';
import { fetchRugcheck } from './checks/rugcheck';
import { checkSellRoute } from './checks/sell-route';

export interface SafetyDeps {
  provider: RpcProvider;
  jupiter: JupiterClient;
  feed: PriceFeed;
  cfg: AppConfig;
}

export interface TokenToAssess {
  address: string;
  source: string;
  lpMint?: string | null;
}

const short = (addr: string) => `${addr.slice(0, 4)}…${addr.slice(-4)}`;

// Token-2022 extensions that change what holding/selling actually means.
const RISKY_EXTENSIONS: Record<string, { weight: number; detail: string }> = {
  transferFeeConfig: { weight: 15, detail: 'token-2022 transfer fee is skimmed on every trade' },
  transferHook: { weight: 25, detail: 'token-2022 transfer hook can run arbitrary logic on transfers' },
  permanentDelegate: { weight: 30, detail: 'token-2022 permanent delegate can move any holder’s tokens' },
  defaultAccountState: { weight: 20, detail: 'token-2022 accounts can start frozen by default' },
  nonTransferable: { weight: 40, detail: 'token-2022 non-transferable — cannot be sold at all' },
};

/**
 * Run every safety check against a candidate and produce a 0–100 risk score
 * plus the specific red flags behind it. The score is an ESTIMATE from public
 * on-chain data — it is never a pass/fail verdict and never a guarantee.
 */
export async function assessToken(token: TokenToAssess, deps: SafetyDeps): Promise<RiskAssessment> {
  const flags: RedFlag[] = [];
  const { provider, jupiter, feed, cfg } = deps;

  // 1. Mint account: authorities renounced? risky token-2022 extensions?
  const mintInfo = await fetchMintInfo(token.address, provider);
  if (!mintInfo) {
    flags.push({ code: 'mint-unreadable', detail: 'mint account missing or not parseable', weight: 30 });
  } else {
    if (mintInfo.mintAuthority) {
      flags.push({
        code: 'mint-authority-active',
        detail: `mint authority ${short(mintInfo.mintAuthority)} can still mint new supply`,
        weight: 25,
      });
    }
    if (mintInfo.freezeAuthority) {
      flags.push({
        code: 'freeze-authority-active',
        detail: `freeze authority ${short(mintInfo.freezeAuthority)} can freeze holder accounts`,
        weight: 30,
      });
    }
    for (const ext of mintInfo.extensions) {
      const risky = RISKY_EXTENSIONS[ext];
      if (risky) flags.push({ code: `token-2022-${ext}`, detail: risky.detail, weight: risky.weight });
    }

    // 2. Holder concentration (largest account excluded as the pool/curve vault).
    try {
      const holders = await fetchHolderStats(token.address, mintInfo.supplyUi, provider);
      if (holders) {
        if (holders.top10ExLargestPct > 50) {
          flags.push({
            code: 'holder-concentration-high',
            detail: `top 10 wallets hold ${holders.top10ExLargestPct.toFixed(0)}% of circulating supply`,
            weight: 25,
          });
        } else if (holders.top10ExLargestPct > 30) {
          flags.push({
            code: 'holder-concentration-elevated',
            detail: `top 10 wallets hold ${holders.top10ExLargestPct.toFixed(0)}% of circulating supply`,
            weight: 15,
          });
        }
        if (holders.top1ExLargestPct > 20) {
          flags.push({
            code: 'single-holder-large',
            detail: `one wallet holds ${holders.top1ExLargestPct.toFixed(0)}% of circulating supply`,
            weight: 10,
          });
        }
      }
    } catch {
      flags.push({ code: 'holders-unreadable', detail: 'could not read largest token accounts', weight: 10 });
    }
  }

  // 3. LP burned/locked (only checkable when we captured the LP mint — Raydium).
  if (token.lpMint) {
    try {
      const burned = await lpBurnedPct(token.lpMint, provider);
      if (burned != null && burned < 90) {
        flags.push({
          code: 'lp-not-burned',
          detail: `only ${burned.toFixed(0)}% of LP supply is burned — the rest may be unlockable`,
          weight: 15,
        });
      }
    } catch {
      flags.push({ code: 'lp-unreadable', detail: 'could not verify LP burn status', weight: 8 });
    }
  }

  // 4. Sell-route / round-trip probe via Jupiter quotes (honeypot signal).
  flags.push(...(await checkSellRoute(token.address, jupiter)));

  // 5. Market data + liquidity floor (also enriches symbol/name).
  const price = await feed.getPrice(token.address);
  if (!price) {
    flags.push({ code: 'no-market-data', detail: 'no indexed market data yet', weight: 10 });
  } else if (price.liquidityUsd != null && price.liquidityUsd < cfg.entry.minLiquidityUsd) {
    flags.push({
      code: 'low-liquidity',
      detail: `pool liquidity $${Math.round(price.liquidityUsd).toLocaleString()} is below the $${cfg.entry.minLiquidityUsd.toLocaleString()} floor`,
      weight: 15,
    });
  }

  // 6. Optional community signal — one extra input, capped at 20% of the score.
  let rugcheckNorm: number | null = null;
  if (cfg.useRugcheck) {
    const rc = await fetchRugcheck(token.address);
    if (rc?.scoreNormalized != null) {
      rugcheckNorm = rc.scoreNormalized;
      for (const risk of rc.riskNames.slice(0, 5)) {
        flags.push({ code: 'rugcheck-community', detail: `RugCheck: ${risk}`, weight: 0 });
      }
    }
  }

  const internal = Math.min(100, flags.reduce((sum, f) => sum + f.weight, 0));
  const riskScore =
    rugcheckNorm == null ? internal : Math.round(0.8 * internal + 0.2 * rugcheckNorm);

  return {
    riskScore,
    redFlags: flags,
    symbol: price?.symbol,
    name: price?.name,
    liquidityUsd: price?.liquidityUsd ?? undefined,
  };
}
