import type { Request } from 'express';

/** The scheme is case-insensitive (RFC 9110). */
const BEARER = /^bearer +([\w-]+\.[\w-]+\.[\w-]+)$/i;

/** The JWT of an `Authorization: Bearer` header, or undefined. */
export function readBearerToken(req: Request): string | undefined {
  return BEARER.exec(req.headers.authorization ?? '')?.[1];
}
