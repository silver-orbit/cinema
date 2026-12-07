import { createHash, randomBytes } from 'node:crypto';

/** 32 random bytes in base64url. */
export const REFRESH_TOKEN_PATTERN = /^[\w-]{43}$/;

export function newRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Random input, so no salt is needed. */
export function digestRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
