import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { PASSWORD_MAX_BYTES } from '../services/password';
import { REFRESH_TOKEN_PATTERN } from '../services/refresh-token';
import { REFRESH_COOKIE } from './refresh-cookie';
import type { SignInResult } from '../services/auth.service';

export const loginEmailSchema = z
  .string()
  .trim()
  .pipe(z.email().max(254).toLowerCase())
  .openapi({ format: 'email', maxLength: 254 });

export const loginBodySchema = z.object({
  email: loginEmailSchema,
  password: z
    .string()
    .min(1)
    .refine((value) => Buffer.byteLength(value) <= PASSWORD_MAX_BYTES, {
      message: `Password must be at most ${PASSWORD_MAX_BYTES} bytes`,
    })
    .openapi({ description: `Password, at most ${PASSWORD_MAX_BYTES} UTF-8 bytes.` }),
  remember: z.boolean().default(false),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const googleSignInBodySchema = z.object({
  credential: z
    .string()
    .min(1)
    .max(4096)
    .openapi({ description: 'ID token (`credential`) from the Google Identity Services button.' }),
  remember: z.boolean().default(false),
});
export type GoogleSignInBody = z.infer<typeof googleSignInBodySchema>;

/** A malformed cookie reads as absent. */
export const refreshCookiesSchema = z.object({
  [REFRESH_COOKIE]: z
    .string()
    .regex(REFRESH_TOKEN_PATTERN)
    .optional()
    .catch(undefined)
    .openapi({ type: 'string', description: 'Refresh token set by login and refresh' }),
});

const BEARER_TOKEN_TYPE = 'Bearer';

const accessTokenDtoSchema = z
  .object({
    accessToken: z.string(),
    tokenType: z.literal(BEARER_TOKEN_TYPE),
    /** Seconds. */
    expiresIn: z.int(),
  })
  .openapi('AccessToken');
type AccessTokenDto = z.infer<typeof accessTokenDtoSchema>;

export const accessTokenResponseSchema = successResponseSchema(
  accessTokenDtoSchema,
  'AccessTokenResponse',
);
export type AccessTokenResponse = z.infer<typeof accessTokenResponseSchema>;

export function toAccessTokenDto({ accessToken, expiresIn }: SignInResult): AccessTokenDto {
  return { accessToken, tokenType: BEARER_TOKEN_TYPE, expiresIn };
}
