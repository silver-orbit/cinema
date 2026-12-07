import type { Env } from './env';

export function createAppConfig(env: Env) {
  return Object.freeze({
    port: env.PORT,
    /** Number of proxies in front of the app. */
    trustProxy: env.TRUST_PROXY,
    corsOrigins: env.CORS_ORIGINS,
    rateLimitPerMinute: env.RATE_LIMIT_PER_MINUTE,
  });
}

export type AppConfig = ReturnType<typeof createAppConfig>;
