import type { Address } from '@solana/kit';
import type { TokenSource } from '@trench/shared';
import type { RpcProvider } from '../solana/rpc';

/** A freshly launched token spotted in program logs. */
export interface CandidateToken {
  mint: string;
  source: TokenSource;
  /** Transaction that created the pool/mint. */
  signature: string;
  symbol?: string;
  name?: string;
  poolAddress?: string;
  /** Raydium LP mint when we could extract it — enables the LP burn check. */
  lpMint?: string;
}

export interface LogEvent {
  signature: string;
  logs: readonly string[];
}

/**
 * One launch venue. Adding a venue means adding a file implementing this —
 * the subscription loop, safety checks, and classifier don't change.
 */
export interface LaunchSource {
  readonly name: TokenSource;
  readonly programId: Address;
  /** Cheap log-line test; must not make RPC calls. */
  matches(logs: readonly string[]): boolean;
  /** Full extraction; may fetch the transaction through the rate limiter. */
  extract(event: LogEvent, provider: RpcProvider): Promise<CandidateToken | null>;
}
