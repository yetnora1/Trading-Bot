import { setTimeout as sleep } from 'node:timers/promises';
import {
  getBase64Encoder,
  getBase64EncodedWireTransaction,
  getTransactionDecoder,
  signTransaction,
  type KeyPairSigner,
  type Signature,
} from '@solana/kit';
import { createLogger, type AppConfig } from '@trench/shared';
import type { JupiterClient, QuoteResponse } from '../jupiter/client';
import { LAMPORTS_PER_SOL, WSOL_MINT } from '../solana/programs';
import type { RpcProvider } from '../solana/rpc';
import { fetchMintInfo } from '../safety/checks/mint-account';
import type { SwapContext, SwapExecutor, SwapResult } from './types';

const log = createLogger('live-executor');

/** Conservative estimate of network + priority fee per swap, in SOL. */
const NETWORK_FEE_ESTIMATE_SOL = 0.001;
const CONFIRM_TIMEOUT_MS = 45_000;
const SWAP_SLIPPAGE_BPS = 500;

export interface LiveExecutorDeps {
  provider: RpcProvider;
  jupiter: JupiterClient;
  signer: KeyPairSigner;
  cfg: AppConfig;
}

/**
 * The ONLY code path in the system that signs and sends real transactions.
 * Identical interface to PaperSwapExecutor; constructed exclusively when
 * TRADING_MODE=live and the explicit risk acknowledgement is set (enforced
 * upstream in loadConfig — this class never re-decides that).
 */
export class LiveSwapExecutor implements SwapExecutor {
  readonly mode = 'live' as const;
  private readonly decimalsCache = new Map<string, number>();

  constructor(private readonly deps: LiveExecutorDeps) {}

  private async decimalsOf(mint: string): Promise<number> {
    const cached = this.decimalsCache.get(mint);
    if (cached !== undefined) return cached;
    const info = await fetchMintInfo(mint, this.deps.provider);
    if (!info) throw new Error(`cannot read mint ${mint} to determine decimals`);
    this.decimalsCache.set(mint, info.decimals);
    return info.decimals;
  }

  private async signAndEncode(base64Tx: string) {
    const bytes = getBase64Encoder().encode(base64Tx);
    const tx = getTransactionDecoder().decode(bytes);
    const signed = await signTransaction([this.deps.signer.keyPair], tx);
    return getBase64EncodedWireTransaction(signed);
  }

  private async confirm(sig: Signature): Promise<void> {
    const deadline = Date.now() + CONFIRM_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const res = await this.deps.provider.limiter.schedule(() =>
        this.deps.provider.rpc.getSignatureStatuses([sig]).send(),
      );
      const status = res.value[0];
      if (status) {
        if (status.err) throw new Error(`swap failed on-chain: ${JSON.stringify(status.err)}`);
        if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') return;
      }
      await sleep(1500);
    }
    throw new Error(`swap ${sig} not confirmed within ${CONFIRM_TIMEOUT_MS / 1000}s`);
  }

  private async executeSwap(
    inputMint: string,
    outputMint: string,
    amountRaw: bigint,
  ): Promise<{ quote: QuoteResponse; signature: string }> {
    const { jupiter, signer, provider } = this.deps;

    const quote = await jupiter.quote(inputMint, outputMint, amountRaw, SWAP_SLIPPAGE_BPS);
    if (!quote) throw new Error(`no Jupiter route ${inputMint} → ${outputMint}`);

    const base64Tx = await jupiter.swapTransaction(quote, signer.address);
    if (!base64Tx) throw new Error('Jupiter swap-transaction build failed');

    const wire = await this.signAndEncode(base64Tx);
    const sig = await provider.limiter.schedule(() =>
      provider.rpc.sendTransaction(wire, { encoding: 'base64', skipPreflight: false, maxRetries: 2n }).send(),
    );
    await this.confirm(sig);
    return { quote, signature: String(sig) };
  }

  /**
   * Post-buy honeypot probe: build and SIMULATE (never send) a sell of what
   * was just bought. A token that can't even simulate a sell is a token we
   * should not be holding.
   */
  private async simulateSell(mint: string, amountRaw: bigint): Promise<boolean> {
    try {
      const { jupiter, signer, provider } = this.deps;
      const quote = await jupiter.quote(mint, WSOL_MINT, amountRaw, SWAP_SLIPPAGE_BPS);
      if (!quote) return false;
      const base64Tx = await jupiter.swapTransaction(quote, signer.address);
      if (!base64Tx) return false;
      const wire = await this.signAndEncode(base64Tx);
      const sim = await provider.limiter.schedule(() =>
        provider.rpc.simulateTransaction(wire, { encoding: 'base64' }).send(),
      );
      return sim.value.err == null;
    } catch (error) {
      log.warn({ mint, error: String(error) }, 'sell simulation errored — treating as failed probe');
      return false;
    }
  }

  async buy(mint: string, sol: number, _ctx: SwapContext): Promise<SwapResult> {
    const lamports = BigInt(Math.round(sol * LAMPORTS_PER_SOL));
    const { quote, signature } = await this.executeSwap(WSOL_MINT, mint, lamports);

    const decimals = await this.decimalsOf(mint);
    const tokenQty = Number(quote.outAmount) / 10 ** decimals;
    if (tokenQty <= 0) throw new Error('buy filled zero tokens');

    const sellProbeOk = await this.simulateSell(mint, BigInt(quote.outAmount));
    if (!sellProbeOk) {
      log.error({ mint }, 'post-buy sell simulation FAILED — position will be exited immediately');
    }

    const amountSol = sol + NETWORK_FEE_ESTIMATE_SOL;
    return {
      price: amountSol / tokenQty,
      tokenQty,
      amountSol,
      feeSol: NETWORK_FEE_ESTIMATE_SOL, // Jupiter's platform fee is inside the fill price
      txSignature: signature,
      sellProbeOk,
    };
  }

  async sell(mint: string, tokenQty: number, _ctx: SwapContext): Promise<SwapResult> {
    const decimals = await this.decimalsOf(mint);
    const amountRaw = BigInt(Math.floor(tokenQty * 10 ** decimals));
    if (amountRaw <= 0n) throw new Error('sell quantity rounds to zero');

    const { quote, signature } = await this.executeSwap(mint, WSOL_MINT, amountRaw);
    const grossSol = Number(quote.outAmount) / LAMPORTS_PER_SOL;
    const netSol = Math.max(0, grossSol - NETWORK_FEE_ESTIMATE_SOL);
    return {
      price: grossSol / tokenQty,
      tokenQty,
      amountSol: netSol,
      feeSol: NETWORK_FEE_ESTIMATE_SOL,
      txSignature: signature,
    };
  }
}
