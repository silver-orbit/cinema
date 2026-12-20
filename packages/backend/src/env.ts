import { z } from 'zod';
import { importServicePublicKey } from './http/service-token';

export const databaseEnvSchema = z.object({
  DATABASE_URL: z.url(),
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
});

export const apiPublicKeySchema = z
  .base64()
  .refine(isApiPublicKey, 'Expected an Ed25519 public key');

function isApiPublicKey(value: string): boolean {
  try {
    importServicePublicKey(value);
    return true;
  } catch {
    return false;
  }
}

export function parseEnv<Schema extends z.ZodType>(
  schema: Schema,
  source: NodeJS.ProcessEnv,
): z.output<Schema> {
  const result = schema.safeParse(source);

  if (!result.success) {
    console.error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
    process.exit(1);
  }

  return result.data;
}
