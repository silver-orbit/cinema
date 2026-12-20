import { isCinemaRole, ROLES } from '@repo/contracts';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import type { AccessTokenVerifier } from './authenticate';
import type { AuthContext } from './auth-context';
import type { JwtConfig } from '@/config';

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const CLOCK_TOLERANCE_SECONDS = 2;

/** The only algorithm accepted (no `alg: none`). */
const JWT_ALGORITHM = 'HS256';

const claimsSchema = z.object({
  sub: z.uuid(),
  sid: z.uuid(),
  role: z.enum(ROLES),
  cid: z.uuid().optional(),
  iat: z.number().int(),
  exp: z.number().int(),
});

export class AccessTokenService implements AccessTokenVerifier {
  readonly ttlSeconds = ACCESS_TOKEN_TTL_SECONDS;

  constructor(private readonly jwt: JwtConfig) {}

  private get key(): Uint8Array {
    return new TextEncoder().encode(this.jwt.secret);
  }

  async issue({ userId, sessionId, role, cinemaId }: AuthContext): Promise<string> {
    if (isCinemaRole(role) !== (cinemaId !== undefined))
      throw new Error('Invalid role and cinema assignment');
    const issuedAt = Math.floor(Date.now() / 1000);
    return new SignJWT({ sid: sessionId, role, cid: cinemaId })
      .setProtectedHeader({ alg: JWT_ALGORITHM, typ: 'JWT' })
      .setSubject(userId)
      .setIssuer(this.jwt.issuer)
      .setAudience(this.jwt.audience)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + this.ttlSeconds)
      .sign(this.key);
  }

  /** Null for any invalid token, including one claiming a longer lifetime than ours. */
  async verify(token: string): Promise<AuthContext | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: [JWT_ALGORITHM],
        issuer: this.jwt.issuer,
        audience: this.jwt.audience,
        maxTokenAge: this.ttlSeconds,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        requiredClaims: ['sub', 'iat', 'exp'],
      });
      const claims = claimsSchema.safeParse(payload);
      if (!claims.success) return null;
      const { sub, sid, role, cid, exp, iat } = claims.data;
      if (isCinemaRole(role) !== (cid !== undefined)) return null;
      const lifetime = exp - iat;
      if (lifetime <= 0 || lifetime > this.ttlSeconds) return null;
      return { userId: sub, sessionId: sid, role, cinemaId: cid };
    } catch {
      return null;
    }
  }
}
