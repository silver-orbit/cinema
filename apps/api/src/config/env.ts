import { importServicePrivateKey, LOG_LEVELS, NODE_ENVS } from '@repo/backend';
import { z } from 'zod';

const databaseEnvSchema = z.object({
  DATABASE_URL: z.url(),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
});

const envSchema = databaseEnvSchema.extend({
  NODE_ENV: z.enum(NODE_ENVS).default('development'),
  JOBS_ENABLED: z.stringbool().default(true),
  ORDER_EXPIRATION_INTERVAL_MS: z.coerce.number().int().min(1000).max(2147483647).default(15000),
  ORDER_EXPIRATION_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(50),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_ISSUER: z.string().min(1).default('cinema-api'),
  JWT_AUDIENCE: z.string().min(1).default('cinema-web'),
  AUTH_OTP_SECRET: z.string().min(32, 'AUTH_OTP_SECRET must be at least 32 characters'),
  SERVICE_PRIVATE_KEY: z.base64().refine(isServicePrivateKey, 'Expected an Ed25519 private key'),
  NOTIFICATION_URL: z.url().default('http://localhost:3002/api/v1'),
  NOTIFICATION_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  PAYMENT_URL: z.url().default('http://localhost:3001/api/v1'),
  PAYMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  /** Without it, POST /auth/google answers 503 and the rest of the API still runs. */
  GOOGLE_CLIENT_ID: z.string().trim().min(1).optional(),
  /** TMDB API Read Access Token. Without it, the TMDB import routes answer 503. */
  TMDB_ACCESS_TOKEN: z.string().trim().min(1).optional(),
  TMDB_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parseEnv(envSchema, source);
}

export function loadDatabaseEnv(source: NodeJS.ProcessEnv = process.env) {
  return parseEnv(databaseEnvSchema, source);
}

function isServicePrivateKey(value: string): boolean {
  try {
    importServicePrivateKey(value);
    return true;
  } catch {
    return false;
  }
}

function parseEnv<Schema extends z.ZodType>(
  schema: Schema,
  source: NodeJS.ProcessEnv,
): z.output<Schema> {
  const result = schema.safeParse(source);

  if (!result.success) {
    console.error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
    process.exit(1);
  }

  return result.data;
}
