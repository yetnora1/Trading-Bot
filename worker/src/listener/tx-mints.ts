import { signature as toSignature } from '@solana/kit';
import { QUOTE_MINTS } from '../solana/programs';
import type { RpcProvider } from '../solana/rpc';

export interface TxTokenInfo {
  /** Non-quote mints that appear in the transaction's post token balances. */
  mints: string[];
  /** Account list of the first top-level instruction for `programId`, if any. */
  accountsFor(programId: string): string[] | null;
}

interface RawInstruction {
  programId: string;
  accounts?: readonly string[];
}

/**
 * Fetch a transaction (rate-limited) and expose the pieces the launch-source
 * extractors need. Instruction-account layouts differ per program version, so
 * extractors treat them as best-effort and fall back to the token-balance scan.
 */
export async function fetchTxTokenInfo(sig: string, provider: RpcProvider): Promise<TxTokenInfo | null> {
  const tx = await provider.limiter.schedule(() =>
    provider.rpc
      .getTransaction(toSignature(sig), {
        maxSupportedTransactionVersion: 0,
        encoding: 'jsonParsed',
      })
      .send(),
  );
  if (!tx || tx.meta?.err) return null;

  const post = (tx.meta?.postTokenBalances ?? []) as ReadonlyArray<{ mint: string }>;
  const mints = [...new Set(post.map((b) => String(b.mint)))].filter((m) => !QUOTE_MINTS.has(m));

  const instructions = (tx.transaction.message.instructions ?? []) as unknown as readonly RawInstruction[];

  return {
    mints,
    accountsFor(programId: string): string[] | null {
      for (const ix of instructions) {
        if (String(ix.programId) === programId && Array.isArray(ix.accounts) && ix.accounts.length > 0) {
          return ix.accounts.map(String);
        }
      }
      return null;
    },
  };
}
