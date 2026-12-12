import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES } from '../services/password';
import { REFRESH_TOKEN_PATTERN } from '../services/refresh-token';
import { REFRESH_COOKIE } from './refresh-cookie';
import type { SignInResult } from '../services/auth.service';

export const loginEmailSchema = z
  .string()
  .trim()
  .pipe(z.email().max(254).toLowerCase())
  .openapi({ format: 'email', maxLength: 254 });

const passwordInputSchema = z
  .string()
  .min(1)
  .refine((value) => Buffer.byteLength(value) <= PASSWORD_MAX_BYTES, {
    message: `Password must be at most ${PASSWORD_MAX_BYTES} bytes`,
  })
  .openapi({ description: `Password, at most ${PASSWORD_MAX_BYTES} UTF-8 bytes.` });

export const passwordSchema = z
  .string()
  .refine((value) => Buffer.byteLength(value) >= PASSWORD_MIN_BYTES, {
    message: `Password must be at least ${PASSWORD_MIN_BYTES} bytes`,
  })
  .refine((value) => Buffer.byteLength(value) <= PASSWORD_MAX_BYTES, {
    message: `Password must be at most ${PASSWORD_MAX_BYTES} bytes`,
  })
  .openapi({
    description: `New password, ${PASSWORD_MIN_BYTES}–${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
  });

export const loginBodySchema = z.object({
  email: loginEmailSchema,
  password: passwordInputSchema,
  remember: z.boolean().default(false),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const changePasswordBodySchema = z.object({
  currentPassword: passwordInputSchema,
  newPassword: passwordSchema,
});
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;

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
