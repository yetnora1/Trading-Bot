import { createKeyPairSignerFromBytes, getBase58Encoder, type KeyPairSigner } from '@solana/kit';

/**
 * Load the live-trading signer from the env-provided secret. The key exists
 * only in memory — it is never logged, never written to disk, and never
 * appears in any error message.
 */
export async function loadWalletSigner(secretBase58: string): Promise<KeyPairSigner> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(getBase58Encoder().encode(secretBase58.trim()));
  } catch {
    throw new Error('WALLET_SECRET_KEY is not valid base58');
  }
  if (bytes.length !== 64) {
    throw new Error(`WALLET_SECRET_KEY must decode to 64 bytes, got ${bytes.length}`);
  }
  return createKeyPairSignerFromBytes(bytes);
}
