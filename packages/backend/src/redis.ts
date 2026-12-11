import type { Logger } from 'pino';
import { RedisStore } from 'rate-limit-redis';
import { createClient } from 'redis';
import type { RateLimitStore } from './middlewares/rate-limit';

type RedisEnv = {
  REDIS_URL: string;
};

/** Not connected yet: call `connect()` before listening and `close()` on shutdown. */
export function createRedis(env: RedisEnv, logger: Logger) {
  const client = createClient({
    url: env.REDIS_URL,
    // While reconnecting, fail commands at once instead of queueing them, so callers that fail
    // open (rate limit) do not wait for the outage to end.
    disableOfflineQueue: true,
    socket: { connectTimeout: 5000 },
    commandOptions: { timeout: 5000, rejectInFlight: true },
  });
  // Without a listener, a lost connection would crash the process; the client reconnects itself.
  client.on('error', (err: unknown) => logger.warn({ err }, 'redis error'));
  return client;
}

export type RedisClient = ReturnType<typeof createRedis>;

/** Rate-limit counters shared by every instance, keys `<prefix>:rl:<name>:<key>`. */
export function redisRateLimitStore(
  client: RedisClient,
  prefix: string,
  logger: Logger,
): RateLimitStore {
  return (name) => ({
    store: new RecoverableRedisStore({
      prefix: `${prefix}:rl:${name}:`,
      sendCommand: (...args: string[]) => client.sendCommand(args),
    }),
    onError: (err, message) => logger.warn({ err, rateLimit: name }, message),
  });
}

// RedisStore keeps its script-loading promises, including a rejected initialization.
class RecoverableRedisStore extends RedisStore {
  private initialization?: Promise<void>;
  private options!: Parameters<RedisStore['init']>[0];

  override init(options: Parameters<RedisStore['init']>[0]): Promise<void> {
    this.options = options;
    return this.ensureInitialized();
  }

  override async increment(key: string) {
    await this.ensureInitialized();
    return super.increment(key);
  }

  override async get(key: string) {
    await this.ensureInitialized();
    return super.get(key);
  }

  private ensureInitialized(): Promise<void> {
    return (this.initialization ??= super.init(this.options).catch((error: unknown) => {
      this.initialization = undefined;
      throw error;
    }));
  }
}
