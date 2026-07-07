import { address } from '@solana/kit';
import type { RpcProvider } from '../../solana/rpc';

export interface MintAccountInfo {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supplyUi: number;
  decimals: number;
  tokenProgram: 'spl-token' | 'spl-token-2022' | 'unknown';
  /** Token-2022 extension names present on the mint. */
  extensions: string[];
}

interface ParsedMintData {
  program?: string;
  parsed?: {
    type?: string;
    info?: {
      mintAuthority?: string | null;
      freezeAuthority?: string | null;
      supply?: string;
      decimals?: number;
      extensions?: Array<{ extension?: string }>;
    };
  };
}

export async function fetchMintInfo(mint: string, provider: RpcProvider): Promise<MintAccountInfo | null> {
  const res = await provider.limiter.schedule(() =>
    provider.rpc.getAccountInfo(address(mint), { encoding: 'jsonParsed' }).send(),
  );
  const value = res.value;
  if (!value) return null;

  const data = value.data as unknown as ParsedMintData;
  const info = data?.parsed?.info;
  if (data?.parsed?.type !== 'mint' || !info) return null;

  const decimals = info.decimals ?? 0;
  const rawSupply = Number(info.supply ?? '0');
  const program =
    data.program === 'spl-token' ? 'spl-token' : data.program === 'spl-token-2022' ? 'spl-token-2022' : 'unknown';

  return {
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    supplyUi: rawSupply / 10 ** decimals,
    decimals,
    tokenProgram: program,
    extensions: (info.extensions ?? []).map((e) => e.extension ?? 'unknown').filter(Boolean),
  };
}
