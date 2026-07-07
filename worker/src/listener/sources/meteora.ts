import type { Address } from '@solana/kit';
import { METEORA_DAMM_PROGRAM, METEORA_DLMM_PROGRAM } from '../../solana/programs';
import type { RpcProvider } from '../../solana/rpc';
import { fetchTxTokenInfo } from '../tx-mints';
import type { CandidateToken, LaunchSource, LogEvent } from '../types';

// Matches InitializeLbPair, InitializeCustomizablePermissionlessLbPair,
// InitializePermissionlessConstantProductPoolWithConfig, etc.
const INIT_POOL_LOG = /Instruction: Initialize\w*(LbPair|Pool)/;

function meteoraSource(programId: Address): LaunchSource {
  return {
    name: 'meteora',
    programId,

    matches(logs) {
      return logs.some((l) => INIT_POOL_LOG.test(l));
    },

    async extract(event: LogEvent, provider: RpcProvider): Promise<CandidateToken | null> {
      const info = await fetchTxTokenInfo(event.signature, provider);
      const mint = info?.mints[0]; // token-balance scan; account layouts vary across pool types
      if (!mint) return null;
      return {
        mint,
        symbol: mint.slice(0, 6), // enriched with the real symbol by the safety pass
        source: 'meteora',
        signature: event.signature,
      };
    },
  };
}

export const meteoraDlmmSource = meteoraSource(METEORA_DLMM_PROGRAM);
export const meteoraDammSource = meteoraSource(METEORA_DAMM_PROGRAM);
