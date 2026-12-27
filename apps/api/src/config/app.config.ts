import type { Env } from './env';

export function createAppConfig(env: Env) {
  return Object.freeze({
    port: env.PORT,
    jobsEnabled: env.JOBS_ENABLED && env.NODE_ENV !== 'test',
    expiration: {
      intervalMs: env.ORDER_EXPIRATION_INTERVAL_MS,
      batchSize: env.ORDER_EXPIRATION_BATCH_SIZE,
    },
    /** Number of proxies in front of the app. */
    trustProxy: env.TRUST_PROXY,
    corsOrigins: env.CORS_ORIGINS,
    webUrl: env.WEB_URL,
    rateLimitPerMinute: env.RATE_LIMIT_PER_MINUTE,
  });
}

export type AppConfig = ReturnType<typeof createAppConfig>;
