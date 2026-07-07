import {
  createSolanaRpc,
  createSolanaRpcSubscriptions,
  type Rpc,
  type RpcSubscriptions,
  type SolanaRpcApi,
  type SolanaRpcSubscriptionsApi,
} from '@solana/kit';
import type { AppConfig } from '@trench/shared';
import { RateLimiter } from './rate-limiter';

/**
 * Everything downstream talks to Solana through this interface, so moving
 * from one RPC vendor's free tier to another (or to a paid tier) is a
 * one-line change in .env, not a refactor.
 */
export interface RpcProvider {
  readonly name: string;
  readonly rpc: Rpc<SolanaRpcApi>;
  readonly subscriptions: RpcSubscriptions<SolanaRpcSubscriptionsApi>;
  /** All HTTP RPC calls go through this so bursts respect the free tier. */
  readonly limiter: RateLimiter;
}

export function createRpcProvider(config: AppConfig): RpcProvider {
  return {
    name: config.rpc.provider,
    rpc: createSolanaRpc(config.rpc.httpUrl),
    subscriptions: createSolanaRpcSubscriptions(config.rpc.wsUrl),
    limiter: new RateLimiter(config.rpc.maxRps),
  };
}
