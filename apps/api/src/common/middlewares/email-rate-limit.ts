import { clientIpKey, createRateLimit } from '@repo/backend';
import type { Request } from 'express';
import { createHash } from 'node:crypto';

/** SHA-256 of the typed email, never the address. Runs before validation: no email counts by IP. */
export function emailKey(req: Request): string {
  const email: unknown = (req.body as { email?: unknown } | undefined)?.email;
  if (typeof email !== 'string' || !email.trim()) return clientIpKey(req);
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

type Options = Omit<Parameters<typeof createRateLimit>[0], 'key'>;

export function emailRateLimit(options: Options) {
  return createRateLimit({ ...options, key: emailKey });
}
