import { BOOKING_LOOKUP_COOKIE } from '@/modules/orders/http/booking-lookup.dto';
import { createHash } from 'node:crypto';

/**
 * The Redis key behind a `booking_lookup=<token>` cookie. Tests delete only their own grants,
 * because test files share one Redis and run in parallel.
 */
export function lookupGrantKey(cookie: string) {
  const token = cookie.split(';')[0]!.slice(BOOKING_LOOKUP_COOKIE.length + 1);
  return `api:orders:lookup:${createHash('sha256').update(token).digest('hex')}`;
}
