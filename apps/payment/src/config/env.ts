import { importServicePublicKey, LOG_LEVELS, NODE_ENVS } from '@repo/backend';
import { z } from 'zod';

export const PAYOS_ADAPTER_MODES = ['payos', 'fake'] as const;
export type PayosAdapterMode = (typeof PAYOS_ADAPTER_MODES)[number];

export const PAYOS_MIN_TIMEOUT_MS = 100;
export const PAYOS_MAX_TIMEOUT_MS = 30_000;

const httpUrlSchema = z.url({ protocol: /^https?$/ });

export const databaseEnvSchema = z.object({
  DATABASE_URL: z.url(),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
});

export type DatabaseEnv = z.infer<typeof databaseEnvSchema>;

export const envSchema = databaseEnvSchema
  .extend({
    NODE_ENV: z.enum(NODE_ENVS).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
    API_SERVICE_PUBLIC_KEY: z.base64().refine(isApiPublicKey, 'Expected an Ed25519 public key'),
    PAYOS_ADAPTER: z.enum(PAYOS_ADAPTER_MODES).default('payos'),
    PAYOS_CLIENT_ID: z.string().trim().min(1).optional(),
    PAYOS_API_KEY: z.string().trim().min(1).optional(),
    PAYOS_CHECKSUM_KEY: z.string().trim().min(1).optional(),
    PAYOS_RETURN_URL: httpUrlSchema,
    PAYOS_CANCEL_URL: httpUrlSchema,
    PAYOS_BASE_URL: httpUrlSchema.default('https://api-merchant.payos.vn'),
    PAYOS_CHECKOUT_BASE_URL: httpUrlSchema.default('https://pay.payos.vn/web'),
    PAYOS_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(PAYOS_MIN_TIMEOUT_MS)
      .max(PAYOS_MAX_TIMEOUT_MS)
      .default(5000),
  })
  .superRefine((data, ctx) => {
    if (data.PAYOS_ADAPTER !== 'payos') return;

    for (const key of ['PAYOS_CLIENT_ID', 'PAYOS_API_KEY', 'PAYOS_CHECKSUM_KEY'] as const) {
      if (!data[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} is required when PAYOS_ADAPTER is payos`,
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parseEnv(envSchema, source);
}

export function loadDatabaseEnv(source: NodeJS.ProcessEnv = process.env): DatabaseEnv {
  return parseEnv(databaseEnvSchema, source);
}

function isApiPublicKey(value: string): boolean {
  try {
    importServicePublicKey(value);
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
