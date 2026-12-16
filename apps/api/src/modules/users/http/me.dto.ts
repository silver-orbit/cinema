import { ROLES } from '@repo/contracts';
import { successResponseSchema } from '@/common/responses';
// Direct import to avoid an auth ↔ users cycle through the auth barrel.
import { OTP_CODE_PATTERN } from '@/modules/auth/services/otp.service';
import { z } from '@/openapi/zod';
import type { User } from '../model/users.model';
import { hasValue, profileFields } from './profile-fields';

export const updateMeBodySchema = z
  .object(profileFields)
  .refine(hasValue, {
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
    cinemaId: z.uuid().nullable(),
    emailVerified: z.boolean(),
    createdAt: z.iso.datetime(),
  })
  .openapi('Me');
type MeDto = z.infer<typeof meDtoSchema>;

export const meResponseSchema = successResponseSchema(meDtoSchema, 'MeResponse');
export type MeResponse = z.infer<typeof meResponseSchema>;

export function toMeDto(user: User): MeDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    dateOfBirth: user.dateOfBirth,
    role: user.role,
    cinemaId: user.cinemaId,
    emailVerified: user.emailVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}
