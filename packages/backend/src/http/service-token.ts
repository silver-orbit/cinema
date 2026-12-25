import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import { UnauthorizedException } from '../errors';
import { SERVICE_NAMES, type ServiceName } from '../service-name';
import { readBearerToken } from './bearer';

export const SERVICE_SCOPES = [
  'emails:send',
  'payments:create',
  'payments:read',
  'payments:cancel',
  'reconciliations:close',
  'chat:create',
  'conversations:manage',
] as const;
export type ServiceScope = (typeof SERVICE_SCOPES)[number];

const ALGORITHM = 'EdDSA';
const SERVICE_TOKEN_TTL_SECONDS = 60;
const CLOCK_TOLERANCE_SECONDS = 5;

const claimsSchema = z.object({
  iss: z.enum(SERVICE_NAMES),
  aud: z.union([z.string(), z.array(z.string())]),
  scope: z.enum(SERVICE_SCOPES),
  iat: z.number().int(),
  exp: z.number().int(),
  nbf: z.number().int().optional(),
});

/** Imports an Ed25519 private key encoded as base64 PKCS#8 DER. */
export function importServicePrivateKey(base64: string): KeyObject {
  const key = createPrivateKey({
    key: Buffer.from(base64, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('Expected an Ed25519 private key');
  return key;
}

/** Imports an Ed25519 public key encoded as base64 SPKI DER. */
export function importServicePublicKey(base64: string): KeyObject {
  const key = createPublicKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('Expected an Ed25519 public key');
  return key;
}

/** Signs a service token for use in the Authorization bearer header. */
export function createServiceTokenSigner(issuer: ServiceName, privateKey: KeyObject) {
  if (privateKey.type !== 'private' || privateKey.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('Expected an Ed25519 private key');
  }

  return async (audience: ServiceName, scope: ServiceScope): Promise<string> => {
    const issuedAt = Math.floor(Date.now() / 1000);
    const { SignJWT } = await import('jose');
    return new SignJWT({ scope })
      .setProtectedHeader({ alg: ALGORITHM, typ: 'JWT' })
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + SERVICE_TOKEN_TTL_SECONDS)
      .sign(privateKey);
  };
}

export type ServiceTokenOptions = {
  audience: ServiceName;
  scope: ServiceScope;
  trustedKeys: Partial<Record<ServiceName, KeyObject>>;
};

/** Requires a valid token from a trusted issuer for the given audience and scope. */
export function requireServiceToken({
  audience,
  scope,
  trustedKeys,
}: ServiceTokenOptions): RequestHandler {
  return async (req, res, next) => {
    const token = readBearerToken(req);
    if (token && (await isValid(token))) return next();

    res.setHeader('WWW-Authenticate', 'Bearer');
    next(new UnauthorizedException());
  };

  async function isValid(token: string): Promise<boolean> {
    try {
      const { compactVerify, decodeJwt } = await import('jose');
      const result = claimsSchema.safeParse(decodeJwt(token));
      if (!result.success) return false;

      const { iss, aud, scope: tokenScope, iat, exp, nbf } = result.data;
      const key = Object.hasOwn(trustedKeys, iss) ? trustedKeys[iss] : undefined;
      if (key?.type !== 'public' || key.asymmetricKeyType !== 'ed25519') return false;

      const { protectedHeader } = await compactVerify(token, key, { algorithms: [ALGORITHM] });
      if (protectedHeader.b64 === false) return false;

      const now = Math.floor(Date.now() / 1000);
      const lifetime = exp - iat;
      const audiences = typeof aud === 'string' ? [aud] : aud;
      return (
        audiences.includes(audience) &&
        tokenScope === scope &&
        lifetime > 0 &&
        lifetime <= SERVICE_TOKEN_TTL_SECONDS &&
        iat <= now + CLOCK_TOLERANCE_SECONDS &&
        exp >= now - CLOCK_TOLERANCE_SECONDS &&
        (nbf === undefined || nbf <= now + CLOCK_TOLERANCE_SECONDS)
      );
    } catch {
      return false;
    }
  }
}
