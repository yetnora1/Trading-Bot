import { address } from '@solana/kit';
import type { RpcProvider } from '../../solana/rpc';

export interface HolderStats {
  /** Share of supply in the single largest account (usually the pool/curve vault), %. */
  largestPct: number;
  /** Share of the top 10 accounts EXCLUDING the largest, as % of supply excluding it. */
  top10ExLargestPct: number;
  /** Share of the single biggest non-pool account, same denominator, %. */
  top1ExLargestPct: number;
}

/**
 * Concentration via getTokenLargestAccounts. The largest account is assumed
 * to be the pool / bonding-curve vault and excluded, so the number reflects
 * how much actual wallets control.
 */
export async function fetchHolderStats(
  mint: string,
  supplyUi: number,
  provider: RpcProvider,
): Promise<HolderStats | null> {
  if (supplyUi <= 0) return null;
  const res = await provider.limiter.schedule(() =>
    provider.rpc.getTokenLargestAccounts(address(mint)).send(),
  );
  const balances = res.value
    .map((v) => Number(v.uiAmountString ?? 0))
    .filter((v) => Number.isFinite(v) && v > 0)
    .sort((a, b) => b - a);
  if (balances.length === 0) return null;

  const largest = balances[0]!;
  const rest = balances.slice(1, 11);
  const denom = Math.max(supplyUi - largest, supplyUi * 0.0001);

  return {
    largestPct: (largest / supplyUi) * 100,
    top10ExLargestPct: (rest.reduce((s, v) => s + v, 0) / denom) * 100,
    top1ExLargestPct: ((rest[0] ?? 0) / denom) * 100,
  };
}
