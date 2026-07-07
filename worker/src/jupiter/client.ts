/**
 * Thin client for Jupiter's public Swap API (free tier). Used by the safety
 * module for route/round-trip checks and by the live engine for execution.
 * Note Jupiter bakes a 0.2% platform fee into ordinary swaps and 1% into
 * pump.fun-routed swaps, on top of normal network fees.
 */
export interface QuoteResponse {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  priceImpactPct: string;
  [key: string]: unknown;
}

export class JupiterClient {
  constructor(private readonly baseUrl: string) {}

  /** Returns null when no route exists (common for brand-new or dead tokens). */
  async quote(
    inputMint: string,
    outputMint: string,
    amount: bigint,
    slippageBps = 300,
  ): Promise<QuoteResponse | null> {
    const url =
      `${this.baseUrl}/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}` +
      `&amount=${amount}&slippageBps=${slippageBps}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const json = (await res.json()) as QuoteResponse & { error?: string };
      if (json.error || !json.outAmount) return null;
      return json;
    } catch {
      return null;
    }
  }

  /** Build the swap transaction for a quote. Returns base64 wire bytes. */
  async swapTransaction(quote: QuoteResponse, userPublicKey: string): Promise<string | null> {
    try {
      const res = await fetch(`${this.baseUrl}/swap/v1/swap`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          quoteResponse: quote,
          userPublicKey,
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: 'auto',
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { swapTransaction?: string };
      return json.swapTransaction ?? null;
    } catch {
      return null;
    }
  }
}
