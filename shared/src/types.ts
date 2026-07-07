export type TokenSource = 'pumpfun' | 'raydium' | 'meteora';

export type SetupTag = 'momentum-continuation' | 'consolidation-break' | 'unclassified';

export type TradingMode = 'paper' | 'live';

/** One specific problem found by the safety checks. */
export interface RedFlag {
  /** Stable machine-readable code, e.g. "mint-authority-active". */
  code: string;
  /** Human-readable specifics, e.g. "top 10 holders own 62% of supply". */
  detail: string;
  /** Contribution to the 0–100 risk score. */
  weight: number;
}

/**
 * The output of the safety module. The score is a risk ESTIMATE built from
 * the specific red flags listed — it is never a pass/fail verdict and never
 * a guarantee that a token is safe.
 */
export interface RiskAssessment {
  /** 0 = fewest red flags found, 100 = most. An estimate, not a guarantee. */
  riskScore: number;
  redFlags: RedFlag[];
  /** Enrichment picked up while checking, if available. */
  symbol?: string;
  name?: string;
  liquidityUsd?: number;
}

export interface LadderTier {
  /** Percent of the ORIGINAL position size to sell at this tier. */
  sellPct: number;
  /** Gain over entry price that triggers this tier, in percent. */
  gainPct: number;
}
