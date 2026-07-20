import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  SLACK_BOT_TOKEN: z.string().min(1, 'SLACK_BOT_TOKEN is required'),
  SLACK_SIGNING_SECRET: z.string().min(1, 'SLACK_SIGNING_SECRET is required'),
  SLACK_APP_TOKEN: z.string().optional(),
  SLACK_SOCKET_MODE: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  SLACK_NOTIFICATION_CHANNEL: z.string().optional().default(''),

  ANTHROPIC_API_KEY: z.string().min(1, 'ANTHROPIC_API_KEY is required'),
  ANTHROPIC_MODEL: z.string().default('claude-sonnet-5'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  OFFICE_TIMEZONE: z.string().default('America/Los_Angeles'),
  NOTIFICATION_HOUR: z
    .string()
    .default('12')
    .transform((v) => Number.parseInt(v, 10)),
  WEEKEND_NOTIFICATIONS_ALLOWED: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  SCHEDULER_INTERVAL_CRON: z.string().default('0 * * * *'),

  PLANT_ADMIN_SLACK_IDS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    ),

  PHOTO_STORAGE_DIR: z.string().default('./storage/photos'),
  PHOTO_PUBLIC_BASE_URL: z.string().default('http://localhost:3000/photos'),

  PORT: z
    .string()
    .default('3000')
    .transform((v) => Number.parseInt(v, 10)),
  LOG_LEVEL: z.string().default('info'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

/**
 * Parses and validates process.env once. Throws on first access if required
 * secrets are missing, rather than letting the app boot into a broken state.
 */
export function getEnv(): Env {
  if (cachedEnv) return cachedEnv;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}
