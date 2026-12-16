import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTPayload } from 'jose';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  GoogleIdTokenVerifier,
  toGoogleProfile,
} from '@/modules/auth/services/google-id-token.verifier';
import { createTestApp } from '@test/support/helpers';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const CLAIMS = { sub: '1234567890', email: 'An@Example.com', email_verified: true, name: 'An' };

let privateKey: CryptoKey;
let verifier: GoogleIdTokenVerifier;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' };
  verifier = new GoogleIdTokenVerifier(CLIENT_ID, createLocalJWKSet({ keys: [jwk] }));
});

function sign(
  claims: JWTPayload = CLAIMS,
  { issuer = 'https://accounts.google.com', audience = CLIENT_ID, expiresIn = '5m' } = {},
) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(privateKey);
}

describe('toGoogleProfile', () => {
  it('lowercases the email and trims the name', () => {
    expect(toGoogleProfile({ ...CLAIMS, name: '  An  ' })).toEqual({
      subject: '1234567890',
      email: 'an@example.com',
      name: 'An',
    });
  });

  it('reads a missing or blank name as null', () => {
    expect(toGoogleProfile({ ...CLAIMS, name: undefined }).name).toBeNull();
    expect(toGoogleProfile({ ...CLAIMS, name: ' ' }).name).toBeNull();
  });

  it('rejects an unverified email', () => {
    expect(() => toGoogleProfile({ ...CLAIMS, email_verified: false })).toThrow(
      expect.objectContaining({ code: 'AUTH.GOOGLE_EMAIL_NOT_VERIFIED' }),
    );
    expect(() => toGoogleProfile({ ...CLAIMS, email_verified: undefined })).toThrow(
      expect.objectContaining({ code: 'AUTH.GOOGLE_EMAIL_NOT_VERIFIED' }),
    );
  });

  it('rejects claims without a subject or email', () => {
    expect(() => toGoogleProfile({ ...CLAIMS, sub: undefined })).toThrow(
      expect.objectContaining({ code: 'AUTH.GOOGLE_TOKEN_INVALID' }),
    );
    expect(() => toGoogleProfile({ ...CLAIMS, email: 'not-an-email' })).toThrow(
      expect.objectContaining({ code: 'AUTH.GOOGLE_TOKEN_INVALID' }),
    );
  });
});

describe('GoogleIdTokenVerifier', () => {
  it('accepts a token Google signed for this client', async () => {
    await expect(verifier.verify(await sign())).resolves.toEqual({
      subject: '1234567890',
      email: 'an@example.com',
      name: 'An',
    });
  });

  it('accepts the issuer without the scheme', async () => {
    await expect(
      verifier.verify(await sign(CLAIMS, { issuer: 'accounts.google.com' })),
    ).resolves.toMatchObject({ subject: '1234567890' });
  });

  it.each([
    ['another client', { audience: 'other-client' }],
    ['another issuer', { issuer: 'https://evil.example.com' }],
    ['an expired token', { expiresIn: '-1m' }],
  ])('rejects a token for %s', async (_, options) => {
    await expect(verifier.verify(await sign(CLAIMS, options))).rejects.toMatchObject({
      code: 'AUTH.GOOGLE_TOKEN_INVALID',
    });
  });

  it('rejects a token signed by another key', async () => {
    const other = await generateKeyPair('RS256');
    const token = await new SignJWT(CLAIMS)
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer('https://accounts.google.com')
      .setAudience(CLIENT_ID)
      .setExpirationTime('5m')
      .sign(other.privateKey);

    await expect(verifier.verify(token)).rejects.toMatchObject({
      code: 'AUTH.GOOGLE_TOKEN_INVALID',
    });
  });

  it('rejects garbage', async () => {
    await expect(verifier.verify('not-a-jwt')).rejects.toMatchObject({
      code: 'AUTH.GOOGLE_TOKEN_INVALID',
    });
  });

  it('answers 503 when no client id is configured', async () => {
    await expect(new GoogleIdTokenVerifier(undefined).verify(await sign())).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });
});

describe('POST /api/v1/auth/google', () => {
  const app = createTestApp();

  it('validates the body', async () => {
    const res = await request(app).post('/api/v1/auth/google').send({});

    expect(res.status).toBe(400);
  });

  it('returns 503 when Google sign-in is not configured', async () => {
    const res = await request(app).post('/api/v1/auth/google').send({ credential: 'token' });

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ success: false, code: 'SERVICE_UNAVAILABLE' });
    expect(res.headers['cache-control']).toBe('no-store');
  });
});
