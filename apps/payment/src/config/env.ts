import { databaseEnvSchema, parseEnv, apiPublicKeySchema } from '@repo/backend/env';
import { PAYMENT_PROVIDERS } from '@/model/payments.model';
import { LOG_LEVELS, NODE_ENVS } from '@repo/backend';
import { z } from 'zod';

const httpUrlSchema = z.url({ protocol: /^https?$/ });
const credential = z.string().trim().min(1);

const base = databaseEnvSchema.extend({
  NODE_ENV: z.enum(NODE_ENVS).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  API_SERVICE_PUBLIC_KEY: apiPublicKeySchema,
  PAYMENT_CALLBACK_KEY: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(24).optional(),
  ),
  PAYMENT_CALLBACK_SECRET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(32).optional(),
  ),
  CORE_URL: httpUrlSchema.default('http://localhost:3000/api/v1'),
  JOBS_ENABLED: z.stringbool().default(true),
});

const providers = z.discriminatedUnion('PAYMENT_PROVIDER', [
  base.extend({
    PAYMENT_PROVIDER: z.literal('payos'),
    PAYOS_CLIENT_ID: credential,
    PAYOS_API_KEY: credential,
    PAYOS_CHECKSUM_KEY: credential,
    PAYOS_RETURN_URL: httpUrlSchema,
    PAYOS_CANCEL_URL: httpUrlSchema,
    PAYOS_BASE_URL: httpUrlSchema.default('https://api-merchant.payos.vn'),
    PAYOS_CHECKOUT_BASE_URL: httpUrlSchema.default('https://pay.payos.vn/web'),
    PAYOS_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(5000),
  }),
  base.extend({
    PAYMENT_PROVIDER: z.literal('mock'),
    NODE_ENV: z.enum(['development', 'test']).default('development'),
    MOCK_CHECKOUT_BASE_URL: httpUrlSchema.optional(),
  }),
]);

// Normalize the legacy selector before validating only the selected provider's settings.
export const envSchema = z
  .looseObject({
    PAYMENT_PROVIDER: z.enum(PAYMENT_PROVIDERS).optional(),
    PAYOS_ADAPTER: z.enum(['payos', 'fake']).optional(),
  })
  .transform((data, ctx) => {
    const legacy = data.PAYOS_ADAPTER === 'fake' ? 'mock' : data.PAYOS_ADAPTER;
    const provider = data.PAYMENT_PROVIDER ?? legacy ?? 'payos';
    if (legacy && legacy !== provider)
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_PROVIDER'],
        message: 'Conflicts with PAYOS_ADAPTER',
      });
    return { ...data, PAYMENT_PROVIDER: provider };
  })
  .pipe(providers);

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return parseEnv(envSchema, source);
}

export function loadDatabaseEnv(source: NodeJS.ProcessEnv = process.env) {
  return parseEnv(databaseEnvSchema, source);
}
