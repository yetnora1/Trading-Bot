import { getBase64Encoder } from '@solana/kit';
import { ByteReader } from '../../solana/bytes';
import { PUMP_FUN_PROGRAM } from '../../solana/programs';
import type { CandidateToken, LaunchSource, LogEvent } from '../types';

// First 8 bytes of sha256("event:CreateEvent") — the Anchor discriminator for
// pump.fun's CreateEvent, emitted as a "Program data:" log on every new mint.
const CREATE_EVENT_DISCRIMINATOR = [27, 114, 169, 77, 222, 235, 99, 118];

const PROGRAM_DATA_PREFIX = 'Program data: ';
const base64 = getBase64Encoder();

/**
 * pump.fun new-mint listener. The CreateEvent payload is right in the logs
 * (name, symbol, mint, bonding curve), so extraction costs zero RPC calls —
 * which matters a lot on a free tier during launch bursts.
 */
export const pumpFunSource: LaunchSource = {
  name: 'pumpfun',
  programId: PUMP_FUN_PROGRAM,

  matches(logs) {
    return logs.some((l) => l.includes('Program log: Instruction: Create'));
  },

  async extract(event: LogEvent): Promise<CandidateToken | null> {
    for (const line of event.logs) {
      if (!line.startsWith(PROGRAM_DATA_PREFIX)) continue;

      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(base64.encode(line.slice(PROGRAM_DATA_PREFIX.length)));
      } catch {
        continue;
      }
      if (bytes.length < 8 + 4 + 4 + 4 + 32 * 3) continue;
      if (!CREATE_EVENT_DISCRIMINATOR.every((v, i) => bytes[i] === v)) continue;

      try {
        const r = new ByteReader(bytes.subarray(8));
        const name = r.string(128);
        const symbol = r.string(64);
        r.string(1024); // uri — unused
        const mint = r.pubkey();
        const bondingCurve = r.pubkey();
        return {
          mint,
          symbol: symbol.trim() || mint.slice(0, 6),
          name: name.trim() || undefined,
          source: 'pumpfun',
          signature: event.signature,
          poolAddress: bondingCurve,
        };
      } catch {
        continue; // layout drift or corrupt log — skip this line
      }
    }
    return null;
  },
};
