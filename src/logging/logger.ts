import pino from 'pino';
import { getEnv } from '@/config/env';

const REDACT_PATHS = [
  'token',
  'secret',
  'apiKey',
  'api_key',
  'signingSecret',
  'signing_secret',
  '*.token',
  '*.secret',
  '*.apiKey',
  '*.api_key',
  '*.signingSecret',
  '*.password',
];

let env: ReturnType<typeof getEnv> | null = null;
try {
  env = getEnv();
} catch {
  // Logger may be constructed before env validation in some test contexts;
  // fall back to sane defaults rather than crashing module load.
  env = null;
}

export const logger = pino({
  level: env?.LOG_LEVEL ?? 'info',
  redact: {
    paths: REDACT_PATHS,
    censor: '[REDACTED]',
  },
  transport:
    env?.NODE_ENV !== 'production'
      ? {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:standard' },
        }
      : undefined,
});

export function childLogger(bindings: Record<string, unknown>) {
  return logger.child(bindings);
}
