import { ServiceUnavailableException } from '@repo/backend';
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import { GoogleEmailNotVerifiedException, GoogleTokenInvalidException } from '../auth.errors';

/** Google signs ID tokens with either form of its issuer. */
export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const GOOGLE_JWKS_URL = new URL('https://www.googleapis.com/oauth2/v3/certs');
const GOOGLE_ALGORITHMS = ['RS256'];

/** Who Google says signed in. */
export type GoogleProfile = {
  /** Google's stable account id (`sub`); the email can change, this cannot. */
  subject: string;
  /** Lower case. */
  email: string;
  name: string | null;
};

const claimsSchema = z.object({
  sub: z.string().min(1).max(255),
  email: z.email().max(254),
  email_verified: z.boolean().optional(),
  name: z.string().optional(),
});

/** Turns verified ID-token claims into a profile, or rejects them. */
export function toGoogleProfile(payload: JWTPayload): GoogleProfile {
  const claims = claimsSchema.safeParse(payload);
  if (!claims.success) throw new GoogleTokenInvalidException();
  // An unverified email may belong to someone else, so it must not sign in or link an account.
  if (claims.data.email_verified !== true) throw new GoogleEmailNotVerifiedException();

  return {
    subject: claims.data.sub,
    email: claims.data.email.toLowerCase(),
    name: claims.data.name?.trim() || null,
  };
}

/** Verifies the `credential` the Google button (Google Identity Services) gives the web. */
export class GoogleIdTokenVerifier {
  /** `keys` defaults to Google's published keys, fetched once and cached by jose. */
  constructor(
    private readonly clientId: string | undefined,
    private readonly keys: JWTVerifyGetKey = createRemoteJWKSet(GOOGLE_JWKS_URL),
  ) {}

  async verify(credential: string): Promise<GoogleProfile> {
    if (!this.clientId) {
      throw new ServiceUnavailableException({ message: 'Google sign-in is not configured' });
    }

    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(credential, this.keys, {
        issuer: GOOGLE_ISSUERS,
        audience: this.clientId,
        algorithms: GOOGLE_ALGORITHMS,
      }));
    } catch (err) {
      if (err instanceof errors.JWKSTimeout || !(err instanceof errors.JOSEError)) {
        // Google's keys could not be downloaded: not the user's fault.
        throw new ServiceUnavailableException({ message: 'Google sign-in is unavailable' });
      }
      throw new GoogleTokenInvalidException();
    }
    return toGoogleProfile(payload);
  }
}
