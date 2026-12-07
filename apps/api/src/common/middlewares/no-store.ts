import type { RequestHandler } from 'express';

/** For responses with tokens or personal data, errors included. */
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
};
