import { ServiceUnavailableException, TooManyRequestsException } from '@repo/backend';
import type { RedisClient } from '@repo/backend/redis';
import type { ChatQuota } from '../services/chat.ports';

const MINUTE_SECONDS = 60;
const DAY_SECONDS = 24 * 60 * 60;
const PER_MINUTE = 5;

export type ChatQuotaLimits = { perUser: number; total: number };

type Counter = { key: string; limit: number; ttlSeconds: number };

/** Every question costs money, so unlike the shared rate limit this one refuses when Redis fails. */
export class RedisChatQuota implements ChatQuota {
  constructor(
    private readonly redis: RedisClient,
    private readonly limits: ChatQuotaLimits,
  ) {}

  /** In this order, a blocked user never uses up the total of everyone else. */
  async take(userId: string): Promise<void> {
    await this.count(minuteCounter(userId));
    const own = this.ownCounter(userId);
    await this.count(own);
    try {
      await this.count(this.totalCounter());
    } catch (error) {
      await this.uncount(own);
      throw error;
    }
  }

  async giveBack(userId: string): Promise<void> {
    await Promise.all([this.ownCounter(userId), this.totalCounter()].map((c) => this.uncount(c)));
  }

  private async count(counter: Counter): Promise<void> {
    const { key, limit, ttlSeconds } = counter;
    const [, used, retryAfterSeconds] = await guard(() =>
      this.redis.multi().set(key, 0, whenMissing(ttlSeconds)).incr(key).ttl(key).execTyped(),
    );
    if (used <= limit) return;
    await this.uncount(counter);
    throw new TooManyRequestsException({ retryAfterSeconds });
  }

  /** The counter may have just expired; a bare DECR would then create one that never does. */
  private async uncount({ key, ttlSeconds }: Counter): Promise<void> {
    await guard(() =>
      this.redis.multi().set(key, 1, whenMissing(ttlSeconds)).decr(key).execTyped(),
    );
  }

  private ownCounter(userId: string): Counter {
    return { key: dailyKey(userId), limit: this.limits.perUser, ttlSeconds: DAY_SECONDS };
  }

  private totalCounter(): Counter {
    return { key: dailyKey('all'), limit: this.limits.total, ttlSeconds: DAY_SECONDS };
  }
}

function minuteCounter(userId: string): Counter {
  return { key: `api:ai:minute:${userId}`, limit: PER_MINUTE, ttlSeconds: MINUTE_SECONDS };
}

function dailyKey(owner: string): string {
  return `api:ai:day:${owner}`;
}

function whenMissing(ttlSeconds: number) {
  return { condition: 'NX', expiration: { type: 'EX', value: ttlSeconds } } as const;
}

async function guard<T>(command: () => Promise<T>): Promise<T> {
  try {
    return await command();
  } catch (cause) {
    throw new ServiceUnavailableException({ cause });
  }
}
