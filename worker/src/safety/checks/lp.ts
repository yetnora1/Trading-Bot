import { address } from '@solana/kit';
import { INCINERATOR } from '../../solana/programs';
import type { RpcProvider } from '../../solana/rpc';

interface ParsedTokenAccount {
  parsed?: { info?: { owner?: string; tokenAmount?: { uiAmountString?: string } } };
}

/**
 * Estimate what share of the LP supply is burned: zero supply counts as fully
 * burned; otherwise LP token accounts owned by the incinerator count toward
 * the burned share. Returns null when it can't be determined.
 */
export async function lpBurnedPct(lpMint: string, provider: RpcProvider): Promise<number | null> {
  const supplyRes = await provider.limiter.schedule(() =>
    provider.rpc.getTokenSupply(address(lpMint)).send(),
  );
  const supplyUi = Number(supplyRes.value.uiAmountString ?? 0);
  if (!Number.isFinite(supplyUi)) return null;
  if (supplyUi <= 0) return 100;

  const largest = await provider.limiter.schedule(() =>
    provider.rpc.getTokenLargestAccounts(address(lpMint)).send(),
  );
  const holders = largest.value.slice(0, 20);
  if (holders.length === 0) return null;

  const accounts = await provider.limiter.schedule(() =>
    provider.rpc
      .getMultipleAccounts(
        holders.map((h) => address(String(h.address))),
        { encoding: 'jsonParsed' },
      )
      .send(),
  );

  let burned = 0;
  accounts.value.forEach((acct, i) => {
    const data = acct?.data as unknown as ParsedTokenAccount | undefined;
    if (data?.parsed?.info?.owner === INCINERATOR) {
      burned += Number(holders[i]?.uiAmountString ?? 0);
    }
  });
  return Math.min(100, (burned / supplyUi) * 100);
}
