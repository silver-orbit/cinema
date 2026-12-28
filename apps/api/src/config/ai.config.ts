import type { Env } from './env';

export function createAiConfig(env: Env) {
  return Object.freeze({
    baseUrl: env.AI_URL,
    timeoutMs: env.AI_TIMEOUT_MS,
    dailyLimits: { perUser: env.AI_DAILY_LIMIT_PER_USER, total: env.AI_DAILY_LIMIT_TOTAL },
    servicePrivateKey: env.SERVICE_PRIVATE_KEY,
  });
}

export type AiConfig = ReturnType<typeof createAiConfig>;
