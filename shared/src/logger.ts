import pino from 'pino';

// Secrets never reach the logger: nothing in the codebase logs env values,
// keys, or signer material — and these paths are redacted defensively anyway.
// Initialized lazily so merely importing this package (e.g. from the Next.js
// dashboard, which never logs) doesn't spin up the pretty-print worker thread.
let root: pino.Logger | undefined;

export function createLogger(module: string) {
  root ??= pino({
    level: process.env.LOG_LEVEL ?? 'info',
    redact: {
      paths: ['secretKey', 'privateKey', 'seed', '*.secretKey', '*.privateKey', '*.seed'],
      censor: '[REDACTED]',
    },
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
    },
  });
  return root.child({ module });
}
