import { PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES, passwordSchema } from '@repo/contracts';
import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { OTP_CODE_PATTERN } from '../services/otp.service';
import { REFRESH_TOKEN_PATTERN } from '../services/refresh-token';
import { REFRESH_COOKIE } from './refresh-cookie';
import type { SignInResult } from '../services/auth.service';
import { PASSWORD_ACTIONS, type PasswordOptionsResult } from '../services/password.service';
import type { RegisterResult } from '../services/registration.service';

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

export const loginBodySchema = z.object({
  email: loginEmailSchema,
  password: passwordInputSchema,
  remember: z.boolean().default(false),
});
export type LoginBody = z.infer<typeof loginBodySchema>;

export const registerBodySchema = z.object({
  email: loginEmailSchema,
  password: passwordSchema.describe(
    `Password, ${PASSWORD_MIN_BYTES}–${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
  ),
  fullName: z.string().trim().min(1).max(100),
});
export type RegisterBody = z.infer<typeof registerBodySchema>;

const otpCodeSchema = z
  .string()
  .regex(OTP_CODE_PATTERN, 'Must be a 6-digit verification code')
  .openapi({ example: '123456' });

export const verifyEmailBodySchema = z.object({
  email: loginEmailSchema,
  code: otpCodeSchema,
});
export type VerifyEmailBody = z.infer<typeof verifyEmailBodySchema>;

export const resendVerificationBodySchema = z.object({
  email: loginEmailSchema,
});
export type ResendVerificationBody = z.infer<typeof resendVerificationBodySchema>;

export const changePasswordBodySchema = z.object({
  currentPassword: passwordInputSchema,
  newPassword: passwordSchema.describe(
    `New password, ${PASSWORD_MIN_BYTES}–${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
  ),
});
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;

export const forgotPasswordBodySchema = z.object({
  email: loginEmailSchema,
});
export type ForgotPasswordBody = z.infer<typeof forgotPasswordBodySchema>;

export const resetPasswordBodySchema = z.object({
  email: loginEmailSchema,
  code: otpCodeSchema,
  newPassword: passwordSchema.describe(
    `New password, ${PASSWORD_MIN_BYTES}–${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
  ),
});
export type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>;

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

const registerDtoSchema = z
  .object({
    email: z.email(),
  })
  .openapi('RegisteredEmail');
export type RegisterDto = z.infer<typeof registerDtoSchema>;

export const registerResponseSchema = successResponseSchema(registerDtoSchema, 'RegisterResponse');
export type RegisterResponse = z.infer<typeof registerResponseSchema>;

export function toRegisterDto({ email }: RegisterResult): RegisterDto {
  return { email };
}

const passwordOptionsDtoSchema = z
  .object({
    action: z.enum(PASSWORD_ACTIONS),
  })
  .openapi('PasswordOptions');
type PasswordOptionsDto = z.infer<typeof passwordOptionsDtoSchema>;

export const passwordOptionsResponseSchema = successResponseSchema(
  passwordOptionsDtoSchema,
  'PasswordOptionsResponse',
);
export type PasswordOptionsResponse = z.infer<typeof passwordOptionsResponseSchema>;

export function toPasswordOptionsDto({ action }: PasswordOptionsResult): PasswordOptionsDto {
  return { action };
}
