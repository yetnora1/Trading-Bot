import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';
import type { LadderTier, TradingMode } from './types';

/**
 * Positions larger than this are rejected at startup no matter what the env
 * says. The default cap (MAX_POSITION_SOL) is far below this.
 */
export const ABSOLUTE_MAX_POSITION_SOL = 0.5;

/** Walk up from cwd so worker/dashboard find the repo-root .env. */
function findRootEnv(startDir: string): string | undefined {
  let dir = startDir;
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return undefined;
}

const envPath = findRootEnv(process.cwd());
if (envPath) loadDotenv({ path: envPath });

const boolString = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  RPC_PROVIDER: z.enum(['helius', 'alchemy', 'custom']).default('helius'),
  HELIUS_API_KEY: z.string().optional(),
  ALCHEMY_API_KEY: z.string().optional(),
  RPC_HTTP_URL: z.string().optional(),
  RPC_WS_URL: z.string().optional(),
  RPC_MAX_RPS: z.coerce.number().positive().max(50).default(8),

  TRADING_MODE: z.enum(['paper', 'live']).default('paper'),
  I_UNDERSTAND_LIVE_TRADING_RISK: z.string().optional(),
  WALLET_SECRET_KEY: z.string().optional(),

  MAX_POSITION_SOL: z.coerce.number().positive().default(0.05),
  MAX_OPEN_POSITIONS: z.coerce.number().int().positive().max(20).default(3),
  DAILY_LOSS_HALT_PCT: z.coerce.number().positive().max(100).default(20),
  SESSION_BANKROLL_SOL: z.coerce.number().positive().default(1),

  MAX_ENTRY_RISK_SCORE: z.coerce.number().min(0).max(100).default(40),
  MIN_LIQUIDITY_USD: z.coerce.number().min(0).default(5000),

  TP_LADDER: z.string().default('25@50,25@100,25@200'),
  TRAILING_STOP_PCT: z.coerce.number().positive().max(95).default(30),
  STOP_LOSS_PCT: z.coerce.number().positive().max(95).default(35),

  USE_RUGCHECK: boolString,

  PAPER_SLIPPAGE_BPS: z.coerce.number().min(0).max(5000).default(150),
  PAPER_NETWORK_FEE_SOL: z.coerce.number().min(0).default(0.0005),

  JUPITER_BASE_URL: z.string().default('https://lite-api.jup.ag'),

  LOG_LEVEL: z.string().default('info'),
});

function parseLadder(raw: string): LadderTier[] {
  const tiers = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = /^(\d+(?:\.\d+)?)@(\d+(?:\.\d+)?)$/.exec(part);
      if (!m) throw new Error(`TP_LADDER entry "${part}" is not in sellPct@gainPct form`);
      return { sellPct: Number(m[1]), gainPct: Number(m[2]) };
    })
    .sort((a, b) => a.gainPct - b.gainPct);
  const totalSell = tiers.reduce((s, t) => s + t.sellPct, 0);
  if (totalSell > 100) throw new Error(`TP_LADDER sells ${totalSell}% — more than 100% of the position`);
  return tiers;
}

export interface AppConfig {
  databaseUrl: string;
  rpc: {
    provider: 'helius' | 'alchemy' | 'custom';
    httpUrl: string;
    wsUrl: string;
    maxRps: number;
  };
  tradingMode: TradingMode;
  walletSecretKey?: string;
  limits: {
    maxPositionSol: number;
    maxOpenPositions: number;
    dailyLossHaltPct: number;
    sessionBankrollSol: number;
  };
  entry: {
    maxRiskScore: number;
    minLiquidityUsd: number;
  };
  exits: {
    ladder: LadderTier[];
    trailingStopPct: number;
    stopLossPct: number;
  };
  useRugcheck: boolean;
  paper: {
    slippageBps: number;
    networkFeeSol: number;
  };
  jupiterBaseUrl: string;
  logLevel: string;
}

function resolveRpcUrls(env: z.infer<typeof schema>): { httpUrl: string; wsUrl: string } {
  switch (env.RPC_PROVIDER) {
    case 'helius': {
      if (!env.HELIUS_API_KEY) {
        throw new Error('RPC_PROVIDER=helius requires HELIUS_API_KEY (free tier: https://helius.dev)');
      }
      return {
        httpUrl: `https://mainnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`,
        wsUrl: `wss://mainnet.helius-rpc.com/?api-key=${env.HELIUS_API_KEY}`,
      };
    }
    case 'alchemy': {
      if (!env.ALCHEMY_API_KEY) {
        throw new Error('RPC_PROVIDER=alchemy requires ALCHEMY_API_KEY (free tier: https://alchemy.com)');
      }
      return {
        httpUrl: `https://solana-mainnet.g.alchemy.com/v2/${env.ALCHEMY_API_KEY}`,
        wsUrl: `wss://solana-mainnet.g.alchemy.com/v2/${env.ALCHEMY_API_KEY}`,
      };
    }
    case 'custom': {
      if (!env.RPC_HTTP_URL || !env.RPC_WS_URL) {
        throw new Error('RPC_PROVIDER=custom requires RPC_HTTP_URL and RPC_WS_URL');
      }
      return { httpUrl: env.RPC_HTTP_URL, wsUrl: env.RPC_WS_URL };
    }
  }
}

let cached: AppConfig | undefined;

/**
 * Load, validate, and gate the configuration.
 *
 * Hard rules enforced here (not merely documented):
 *  - paper is the default mode; live requires the explicit risk acknowledgement
 *  - live mode requires a wallet key (a fresh, project-only keypair)
 *  - position size can never exceed ABSOLUTE_MAX_POSITION_SOL
 */
export function loadConfig(): AppConfig {
  if (cached) return cached;

  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  const env = parsed.data;

  if (env.TRADING_MODE === 'live') {
    if (env.I_UNDERSTAND_LIVE_TRADING_RISK !== 'true') {
      throw new Error(
        'TRADING_MODE=live requires I_UNDERSTAND_LIVE_TRADING_RISK=true. ' +
          'Refusing to start. Review your paper-trading realized results first.',
      );
    }
    if (!env.WALLET_SECRET_KEY) {
      throw new Error(
        'TRADING_MODE=live requires WALLET_SECRET_KEY — a FRESH keypair created only ' +
          'for this project (npm run wallet:new), funded only with what you can afford to lose.',
      );
    }
  }

  if (env.MAX_POSITION_SOL > ABSOLUTE_MAX_POSITION_SOL) {
    throw new Error(
      `MAX_POSITION_SOL=${env.MAX_POSITION_SOL} exceeds the absolute cap of ` +
        `${ABSOLUTE_MAX_POSITION_SOL} SOL. Refusing to start.`,
    );
  }

  cached = {
    databaseUrl: env.DATABASE_URL,
    rpc: { provider: env.RPC_PROVIDER, ...resolveRpcUrls(env), maxRps: env.RPC_MAX_RPS },
    tradingMode: env.TRADING_MODE,
    walletSecretKey: env.WALLET_SECRET_KEY || undefined,
    limits: {
      maxPositionSol: env.MAX_POSITION_SOL,
      maxOpenPositions: env.MAX_OPEN_POSITIONS,
      dailyLossHaltPct: env.DAILY_LOSS_HALT_PCT,
      sessionBankrollSol: env.SESSION_BANKROLL_SOL,
    },
    entry: {
      maxRiskScore: env.MAX_ENTRY_RISK_SCORE,
      minLiquidityUsd: env.MIN_LIQUIDITY_USD,
    },
    exits: {
      ladder: parseLadder(env.TP_LADDER),
      trailingStopPct: env.TRAILING_STOP_PCT,
      stopLossPct: env.STOP_LOSS_PCT,
    },
    useRugcheck: env.USE_RUGCHECK,
    paper: {
      slippageBps: env.PAPER_SLIPPAGE_BPS,
      networkFeeSol: env.PAPER_NETWORK_FEE_SOL,
    },
    jupiterBaseUrl: env.JUPITER_BASE_URL,
    logLevel: env.LOG_LEVEL,
  };
  return cached;
}
