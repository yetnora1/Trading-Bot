import { getBase58Decoder } from '@solana/kit';

const base58 = getBase58Decoder();
const utf8 = new TextDecoder();

/** Minimal borsh-style reader for decoding Anchor event payloads from logs. */
export class ByteReader {
  private off = 0;
  private readonly view: DataView;

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  get remaining(): number {
    return this.buf.length - this.off;
  }

  u32(): number {
    if (this.remaining < 4) throw new Error('buffer underrun reading u32');
    const v = this.view.getUint32(this.off, true);
    this.off += 4;
    return v;
  }

  bytes(n: number): Uint8Array {
    if (this.remaining < n) throw new Error(`buffer underrun reading ${n} bytes`);
    const out = this.buf.subarray(this.off, this.off + n);
    this.off += n;
    return out;
  }

  string(maxLen = 512): string {
    const len = this.u32();
    if (len > maxLen) throw new Error(`implausible string length ${len}`);
    return utf8.decode(this.bytes(len));
  }

  pubkey(): string {
    return base58.decode(this.bytes(32));
  }
}

/** Fixed-capacity set for dedup — oldest entries evicted first. */
export class LruSet {
  private set = new Set<string>();

  constructor(private readonly capacity: number) {}

  has(key: string): boolean {
    return this.set.has(key);
  }

  add(key: string): void {
    if (this.set.size >= this.capacity) {
      const oldest = this.set.values().next().value;
      if (oldest !== undefined) this.set.delete(oldest);
    }
    this.set.add(key);
  }
}
