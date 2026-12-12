import { ROLES } from '@repo/contracts';
import { successResponseSchema } from '@/common/responses';
// Direct import to avoid an auth ↔ users cycle through the auth barrel.
import { OTP_CODE_PATTERN } from '@/modules/auth/services/otp.service';
import { z } from '@/openapi/zod';
import type { Profile } from '../services/profile.service';

/** `0` or `+84`, then 9 digits. */
const VIETNAMESE_PHONE = /^(0|\+84)\d{9}$/;
const MIN_DATE_OF_BIRTH = '1900-01-01';

/** Today as a `YYYY-MM-DD` date in Vietnam, where users enter their birthday. */
export function todayInVietnam(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
}

export const updateMeBodySchema = z
  .object({
    fullName: z.string().trim().min(1).max(100).optional(),
    phone: z
      .string()
      .trim()
      .regex(VIETNAMESE_PHONE, 'Must be 0 or +84 followed by 9 digits')
      .nullable()
      .optional()
      .openapi({ description: 'Send `null` to clear.', example: '0901234567' }),
    dateOfBirth: z.iso
      .date()
      .refine((date) => date >= MIN_DATE_OF_BIRTH, `Must not be before ${MIN_DATE_OF_BIRTH}`)
      .refine((date) => date <= todayInVietnam(), 'Must not be in the future')
      .nullable()
      .optional()
      .openapi({ description: '`YYYY-MM-DD`. Send `null` to clear.', example: '2000-02-29' }),
  })
  // Unknown fields such as `role` or `email` are stripped, so a body of only those is empty.
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one of fullName, phone, dateOfBirth',
  })
  .openapi('UpdateMeRequest');
export type UpdateMeBody = z.infer<typeof updateMeBodySchema>;

export const requestEmailChangeBodySchema = z
  .object({
    newEmail: z
      .string()
      .trim()
      .pipe(z.email().max(254).toLowerCase())
      .openapi({ format: 'email', maxLength: 254 }),
  })
  .openapi('RequestEmailChangeRequest');
export type RequestEmailChangeBody = z.infer<typeof requestEmailChangeBodySchema>;

export const confirmEmailChangeBodySchema = z
  .object({
    code: z
      .string()
      .regex(OTP_CODE_PATTERN, 'Must be a 6-digit verification code')
      .openapi({ example: '123456' }),
  })
  .openapi('ConfirmEmailChangeRequest');
export type ConfirmEmailChangeBody = z.infer<typeof confirmEmailChangeBodySchema>;

const meDtoSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    fullName: z.string(),
    phone: z.string().nullable(),
    dateOfBirth: z.iso.date().nullable(),
    role: z.enum(ROLES),
    emailVerified: z.boolean(),
    hasPassword: z.boolean().openapi({
      description: 'False when the user only signs in with Google: offer "set a password".',
    }),
    createdAt: z.iso.datetime(),
  })
  .openapi('Me');
type MeDto = z.infer<typeof meDtoSchema>;

export const meResponseSchema = successResponseSchema(meDtoSchema, 'MeResponse');
export type MeResponse = z.infer<typeof meResponseSchema>;

export function toMeDto(profile: Profile): MeDto {
  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.fullName,
    phone: profile.phone,
    dateOfBirth: profile.dateOfBirth,
    role: profile.role,
    emailVerified: profile.emailVerifiedAt !== null,
    hasPassword: profile.hasPassword,
    createdAt: profile.createdAt.toISOString(),
  };
}
