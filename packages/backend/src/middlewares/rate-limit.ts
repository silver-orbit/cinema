import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { TooManyRequestsException } from '../errors/common.exception';

export type RateLimitOptions = {
  /** Requests allowed per window for one key. */
  limit: number;
  /** Window length. Default one minute. */
  windowMs?: number;
  /**
   * What is counted, for example the user id or `email:ip`. Default: the client IP.
   * Wrap an IP in `ipKeyGenerator` so all addresses of one IPv6 subnet share a counter.
   */
  key?: (req: Request) => string;
};

/**
 * Fixed-window limit kept in memory. Each call has its own counter, so a limit mounted on a route
 * only counts that route. Over the limit → 429 TOO_MANY_REQUESTS with `Retry-After`.
 */
export function createRateLimit({ limit, windowMs = 60_000, key }: RateLimitOptions) {
  return rateLimit({
    windowMs,
    limit,
    keyGenerator: key ?? ((req) => ipKeyGenerator(req.ip ?? '')),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new TooManyRequestsException({ retryAfterSeconds: windowMs / 1000 }));
    },
  });
}
