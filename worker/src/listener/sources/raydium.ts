import { QUOTE_MINTS, RAYDIUM_AMM_V4_PROGRAM } from '../../solana/programs';
import type { RpcProvider } from '../../solana/rpc';
import { fetchTxTokenInfo } from '../tx-mints';
import type { CandidateToken, LaunchSource, LogEvent } from '../types';

// initialize2 account layout (best effort — verified against AMM v4):
// 4 = amm pool, 7 = lp mint, 8 = coin mint, 9 = pc mint.
const IDX_POOL = 4;
const IDX_LP_MINT = 7;
const IDX_COIN_MINT = 8;
const IDX_PC_MINT = 9;

/** Raydium AMM v4 new-pool listener (pool creation logs "initialize2"). */
export const raydiumSource: LaunchSource = {
  name: 'raydium',
  programId: RAYDIUM_AMM_V4_PROGRAM,

  matches(logs) {
    return logs.some((l) => l.includes('initialize2'));
  },

  async extract(event: LogEvent, provider: RpcProvider): Promise<CandidateToken | null> {
    const info = await fetchTxTokenInfo(event.signature, provider);
    if (!info) return null;

    let mint: string | undefined;
    let lpMint: string | undefined;
    let poolAddress: string | undefined;

    const accounts = info.accountsFor(String(RAYDIUM_AMM_V4_PROGRAM));
    if (accounts && accounts.length > IDX_PC_MINT) {
      poolAddress = accounts[IDX_POOL];
      lpMint = accounts[IDX_LP_MINT];
      const coin = accounts[IDX_COIN_MINT]!;
      const pc = accounts[IDX_PC_MINT]!;
      mint = !QUOTE_MINTS.has(coin) ? coin : !QUOTE_MINTS.has(pc) ? pc : undefined;
    }
    mint ??= info.mints[0]; // fallback: token-balance scan

    if (!mint) return null;
    return {
      mint,
      symbol: mint.slice(0, 6), // enriched with the real symbol by the safety pass
      source: 'raydium',
      signature: event.signature,
      poolAddress,
      lpMint,
    };
  },
};
