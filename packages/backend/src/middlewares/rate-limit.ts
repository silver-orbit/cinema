import { rateLimit } from 'express-rate-limit';
import { TooManyRequestsException } from '../errors/common.exception';

export function createRateLimit(limitPerMinute: number) {
  const windowMs = 60_000;

  return rateLimit({
    windowMs,
    limit: limitPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new TooManyRequestsException({ retryAfterSeconds: windowMs / 1000 }));
    },
  });
}
