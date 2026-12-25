import { LOG_LEVELS, NODE_ENVS } from '@repo/backend';
import { apiPublicKeySchema, databaseEnvSchema, parseEnv } from '@repo/backend/env';
import { z } from 'zod';

const envSchema = databaseEnvSchema.extend({
  NODE_ENV: z.enum(NODE_ENVS).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3003),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  API_SERVICE_PUBLIC_KEY: apiPublicKeySchema,
  CORE_URL: z.url().default('http://localhost:3000/api/v1'),
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_PROJECT_ID: z.string().min(1).optional(),
  OPENAI_BASE_URL: z.url().optional(),
  AI_MODEL: z.string().min(1).default('gpt-6-luna'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parseEnv(envSchema, source);
}

export function loadDatabaseEnv(source: NodeJS.ProcessEnv = process.env) {
  return parseEnv(databaseEnvSchema, source);
}
