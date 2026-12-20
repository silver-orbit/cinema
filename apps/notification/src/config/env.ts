import { databaseEnvSchema, parseEnv, apiPublicKeySchema } from '@repo/backend/env';
import { LOG_LEVELS, NODE_ENVS } from '@repo/backend';
import { z } from 'zod';

const envSchema = databaseEnvSchema.extend({
  NODE_ENV: z.enum(NODE_ENVS).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  SMTP_HOST: z.string().min(1).default('localhost'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  SMTP_SECURE: z.stringbool().default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.string().default('Cinema <no-reply@cinema.local>'),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  JOBS_ENABLED: z.stringbool().default(true),
  API_SERVICE_PUBLIC_KEY: apiPublicKeySchema,
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parseEnv(envSchema, source);
}

export function loadDatabaseEnv(source: NodeJS.ProcessEnv = process.env) {
  return parseEnv(databaseEnvSchema, source);
}
