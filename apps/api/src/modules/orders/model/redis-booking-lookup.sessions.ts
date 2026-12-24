import { SERVICE_NAME } from '@/config';
import { ServiceUnavailableException } from '@repo/backend';
import type { RedisClient } from '@repo/backend/redis';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { BookingLookupGrant, BookingLookupSessions } from './booking-lookup.model';

export const BOOKING_LOOKUP_TTL_SECONDS = 10 * 60;

const grantSchema = z.strictObject({
  email: z.string().min(1),
  bookingCode: z.string().min(1).nullable(),
});

/** Only the SHA-256 of the cookie token is a Redis key, so a key dump cannot be replayed. */
const keyOf = (token: string) =>
  `${SERVICE_NAME}:orders:lookup:${createHash('sha256').update(token).digest('hex')}`;

/** Short-lived grants after a guest verified their email by OTP. Expire on their own after 10 minutes. */
export class RedisBookingLookupSessions implements BookingLookupSessions {
  readonly ttlSeconds = BOOKING_LOOKUP_TTL_SECONDS;

  constructor(private readonly redis: RedisClient) {}

  async create(grant: BookingLookupGrant) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.ttlSeconds * 1000);
    try {
      await this.redis.set(keyOf(token), JSON.stringify(grant), { EX: this.ttlSeconds });
    } catch (cause) {
      throw new ServiceUnavailableException({ cause });
    }
    return { token, expiresAt };
  }

  async end(token: string) {
    try {
      await this.redis.del(keyOf(token));
    } catch (cause) {
      throw new ServiceUnavailableException({ cause });
    }
  }

  async find(token: string) {
    let raw: string | null;
    try {
      raw = await this.redis.get(keyOf(token));
    } catch (cause) {
      throw new ServiceUnavailableException({ cause });
    }
    if (!raw) return undefined;
    try {
      const parsed = grantSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
}
