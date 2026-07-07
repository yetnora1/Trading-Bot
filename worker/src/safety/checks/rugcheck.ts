/**
 * Optional community rug-risk signal from RugCheck's free API. Strictly one
 * ADDITIONAL input blended into the score — never a replacement for the
 * direct on-chain checks in this module. Fails open (null) on any error.
 */
export interface RugcheckSummary {
  /** 0–100, higher = riskier (their normalised scale). */
  scoreNormalized: number | null;
  riskNames: string[];
}

export async function fetchRugcheck(mint: string): Promise<RugcheckSummary | null> {
  try {
    const res = await fetch(`https://api.rugcheck.xyz/v1/tokens/${mint}/report/summary`, {
      signal: AbortSignal.timeout(6000),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      score_normalised?: number;
      risks?: Array<{ name?: string }>;
    };
    const norm = json.score_normalised;
    return {
      scoreNormalized:
        typeof norm === 'number' && Number.isFinite(norm) ? Math.max(0, Math.min(100, norm)) : null,
      riskNames: (json.risks ?? []).map((r) => r.name ?? '').filter(Boolean),
    };
  } catch {
    return null;
  }
}
