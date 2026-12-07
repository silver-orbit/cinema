import { createHash, randomBytes } from 'node:crypto';

export function newRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Random input, so no salt is needed. */
export function digestRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
