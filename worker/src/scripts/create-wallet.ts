import { generateKeyPairSync } from 'node:crypto';
import { getBase58Decoder } from '@solana/kit';

/**
 * Generate a FRESH keypair for this project only. Printed once to this
 * terminal — never logged, never written to disk, never touching git.
 */
const { publicKey, privateKey } = generateKeyPairSync('ed25519');

// ed25519 DER layouts: pkcs8 private = 48 bytes (seed is the last 32),
// spki public = 44 bytes (key is the last 32).
const pkcs8 = privateKey.export({ type: 'pkcs8', format: 'der' }) as Buffer;
const spki = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
const seed = new Uint8Array(pkcs8.subarray(pkcs8.length - 32));
const pub = new Uint8Array(spki.subarray(spki.length - 32));

// Solana's 64-byte secret-key format: seed || public key.
const secret = new Uint8Array(64);
secret.set(seed, 0);
secret.set(pub, 32);

const base58 = getBase58Decoder();

console.log('─'.repeat(70));
console.log(' Fresh project-only wallet generated (nothing written to disk).');
console.log('');
console.log(` Public address:    ${base58.decode(pub)}`);
console.log(` WALLET_SECRET_KEY= ${base58.decode(secret)}`);
console.log('');
console.log(' Rules (from the project hard constraints):');
console.log('  • paste the secret into .env ONLY — .env is git-ignored; never commit it');
console.log('  • fund it ONLY with an amount you can fully afford to lose');
console.log('  • this wallet is for this bot alone — never mix in other holdings');
console.log('─'.repeat(70));
