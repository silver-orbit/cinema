import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit, type Store } from 'express-rate-limit';
import { TooManyRequestsException } from '../errors/common.exception';

/**
 * Where counters live, per limit name. Build one with `redisRateLimitStore` of
 * `@repo/backend/redis`; a store failure goes to `onError` and the request goes through.
 */
export type RateLimitStore = (name: string) => {
  store: Store;
  onError: (err: unknown, message?: string) => void;
};

export type RateLimitOptions = {
  /** Names the counter; two limits with different names never share one. Default `global`. */
  name?: string;
  /** Requests allowed per window for one key. */
  limit: number;
  /** Default one minute. */
  windowMs?: number;
  /** Default: the client IP. Build keys holding an IP with `clientIpKey`. */
  key?: (req: Request) => string;
  /** Without it, the limit counts in memory (tests, API-wide limit). */
  store?: RateLimitStore;
};

/** All addresses of one IPv6 /56 subnet share this key. */
export function clientIpKey(req: Request): string {
  return ipKeyGenerator(req.ip ?? '');
}

/** Fixed window. Over the limit → 429 TOO_MANY_REQUESTS with `Retry-After`. */
export function createRateLimit({
  name = 'global',
  limit,
  windowMs = 60_000,
  key,
  store,
}: RateLimitOptions): RequestHandler {
  const shared = store?.(name);
  return rateLimit({
    windowMs,
    limit,
    keyGenerator: key ?? clientIpKey,
    standardHeaders: 'draft-8',
    identifier: name,
    legacyHeaders: false,
    ...(shared && {
      store: shared.store,
      passOnStoreError: true,
      logger: { error: shared.onError, warn: shared.onError },
    }),
    handler: (_req, _res, next) => {
      next(new TooManyRequestsException({ retryAfterSeconds: windowMs / 1000 }));
    },
  });
}
