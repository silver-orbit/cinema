import { generateKeyPairSync } from 'node:crypto';
import type { Request, Response } from 'express';
import { decodeJwt, decodeProtectedHeader, SignJWT, type JWTPayload } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UnauthorizedException } from '../src/errors';
import {
  createServiceTokenSigner,
  importServicePrivateKey,
  importServicePublicKey,
  requireServiceToken,
} from '../src/http/service-token';

const now = 1_800_000_000;
const keys = generateKeyPairSync('ed25519');
const fallbackKeys = generateKeyPairSync('ed25519');
const privateKey = importServicePrivateKey(
  keys.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
);
const publicKey = importServicePublicKey(
  keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
);
const signAsApi = createServiceTokenSigner('api', privateKey);
const guard = requireServiceToken({
  audience: 'notification',
  scope: 'emails:send',
  trustedKeys: { api: publicKey },
});

function signClaims(overrides: JWTPayload = {}, key = privateKey) {
  return new SignJWT({
    iss: 'api',
    aud: 'notification',
    scope: 'emails:send',
    iat: now,
    exp: now + 60,
    ...overrides,
  })
    .setProtectedHeader({ alg: 'EdDSA' })
    .sign(key);
}

async function authorize(authorization?: string) {
  const setHeader = vi.fn();
  const next = vi.fn();
  await guard(
    { headers: { authorization } } as Request,
    { setHeader } as unknown as Response,
    next,
  );
  return { setHeader, next };
}

describe('service tokens', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now * 1000));
  });

  afterEach(() => vi.useRealTimers());

  it('signs an EdDSA bearer token with a 60-second lifetime', async () => {
    const token = await signAsApi('notification', 'emails:send');
    expect(decodeProtectedHeader(token)).toMatchObject({ alg: 'EdDSA' });
    expect(decodeJwt(token)).toEqual({
      iss: 'api',
      aud: 'notification',
      scope: 'emails:send',
      iat: now,
      exp: now + 60,
    });

    const { next, setHeader } = await authorize(`bearer ${token}`);
    expect(next).toHaveBeenCalledExactlyOnceWith();
    expect(setHeader).not.toHaveBeenCalled();
  });

  it('signs and verifies a payment:create token for the payment audience', async () => {
    const paymentGuard = requireServiceToken({
      audience: 'payment',
      scope: 'payments:create',
      trustedKeys: { api: publicKey },
    });
    const token = await signAsApi('payment', 'payments:create');
    expect(decodeJwt(token)).toEqual({
      iss: 'api',
      aud: 'payment',
      scope: 'payments:create',
      iat: now,
      exp: now + 60,
    });

    const setHeader = vi.fn();
    const next = vi.fn();
    await paymentGuard(
      { headers: { authorization: `Bearer ${token}` } } as Request,
      { setHeader } as unknown as Response,
      next,
    );
    expect(next).toHaveBeenCalledExactlyOnceWith();
    expect(setHeader).not.toHaveBeenCalled();
  });

  it.each([
    ['iat exactly 5 seconds in the future', now + 5, now + 65],
    ['exp exactly 5 seconds in the past', now - 65, now - 5],
  ])('accepts %s', async (_case, iat, exp) => {
    const { next } = await authorize(`Bearer ${await signClaims({ iat, exp })}`);
    expect(next).toHaveBeenCalledExactlyOnceWith();
  });

  it.each([
    ['iat 6 seconds in the future', { iat: now + 6, exp: now + 66 }],
    ['exp 6 seconds in the past', { iat: now - 66, exp: now - 6 }],
    ['a 61-second lifetime within the clock tolerance', { iat: now + 5, exp: now + 66 }],
    ['a zero lifetime', { exp: now }],
    ['a negative lifetime', { exp: now - 1 }],
    ['a wrong audience', { aud: 'payment' }],
    ['a wrong scope', { scope: 'other' }],
    ['a valid scope for a different endpoint', { scope: 'payments:create' }],
    ['an untrusted issuer even with the API key', { iss: 'payment' }],
    ['an inherited issuer name', { iss: 'constructor' }],
    ['no issuer', { iss: undefined }],
    ['no audience', { aud: undefined }],
    ['no scope', { scope: undefined }],
    ['no iat', { iat: undefined }],
    ['no exp', { exp: undefined }],
    ['a fractional timestamp', { iat: now + 0.5 }],
    ['a future nbf beyond the tolerance', { nbf: now + 6 }],
  ])('rejects %s', async (_case, claims) => {
    const { next, setHeader } = await authorize(`Bearer ${await signClaims(claims)}`);
    expect(next).toHaveBeenCalledExactlyOnceWith(expect.any(UnauthorizedException));
    expect(setHeader).toHaveBeenCalledWith('WWW-Authenticate', 'Bearer');
  });

  it('rejects a token signed by a different key', async () => {
    const token = await signClaims({}, fallbackKeys.privateKey);
    const { next } = await authorize(`Bearer ${token}`);
    expect(next).toHaveBeenCalledExactlyOnceWith(expect.any(UnauthorizedException));
  });

  it('rejects a token signed with HS256', async () => {
    const token = await new SignJWT({ iss: 'api', aud: 'notification', scope: 'emails:send' })
      .setIssuedAt(now)
      .setExpirationTime(now + 60)
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new Uint8Array(32));

    const { next } = await authorize(`Bearer ${token}`);
    expect(next).toHaveBeenCalledExactlyOnceWith(expect.any(UnauthorizedException));
  });

  it.each([undefined, 'Basic abc', 'Bearer invalid.jwt.signature'])(
    'rejects header %s',
    async (header) => {
      const { next, setHeader } = await authorize(header);
      expect(next).toHaveBeenCalledExactlyOnceWith(expect.any(UnauthorizedException));
      expect(setHeader).toHaveBeenCalledWith('WWW-Authenticate', 'Bearer');
    },
  );
});

it('rejects DER keys that use a different curve', () => {
  const other = generateKeyPairSync('ed448');
  const privateDer = other.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
  const publicDer = other.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

  expect(() => importServicePrivateKey(privateDer)).toThrow('Ed25519 private key');
  expect(() => importServicePublicKey(publicDer)).toThrow('Ed25519 public key');
});
