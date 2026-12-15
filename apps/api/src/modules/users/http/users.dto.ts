import { PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES, passwordSchema, ROLES } from '@repo/contracts';
import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
// Direct import to avoid an auth ↔ users cycle through the auth barrel.
import { AUTH_PROVIDERS } from '@/modules/auth/model/auth.model';
import { z } from '@/openapi/zod';
import { EMPLOYEE_ROLES, USER_SORT_FIELDS, USER_STATUSES } from '../model/users.model';
import type { AdminUser } from '../services/users.service';
import { hasValue, profileFields } from './profile-fields';

export const listUsersQuerySchema = pageQuerySchema.extend({
  q: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((value) => !value.includes('\0'), 'Must not contain a NUL character')
    .optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  // Not z.coerce.boolean(): it reads the string 'false' as true.
  emailVerified: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional()
    .openapi({ type: 'boolean' }),
  sort: sortQuerySchema(USER_SORT_FIELDS, ['createdAt:desc']),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

const emailSchema = z.string().trim().pipe(z.email().max(254).toLowerCase());

const newPasswordSchema = passwordSchema.describe(
  `Password, ${PASSWORD_MIN_BYTES}–${PASSWORD_MAX_BYTES} UTF-8 bytes.`,
);

export const createUserBodySchema = z
  .object({
    email: emailSchema.openapi({ type: 'string', format: 'email', maxLength: 254 }),
    fullName: z.string().trim().min(1).max(100),
    role: z.enum(EMPLOYEE_ROLES),
    cinemaId: z
      .uuid()
      .toLowerCase()
      .optional()
      .describe('Required for staff and managers. Omit for admins.'),
    password: newPasswordSchema,
  })
  .openapi('CreateUserRequest');
export type CreateUserBody = z.infer<typeof createUserBodySchema>;

export const resetUserPasswordBodySchema = z
  .object({ newPassword: newPasswordSchema })
  .openapi('ResetUserPasswordRequest');
export type ResetUserPasswordBody = z.infer<typeof resetUserPasswordBodySchema>;

export const updateUserBodySchema = z
  .object({
    ...profileFields,
    email: emailSchema.optional().openapi({
      type: 'string',
      format: 'email',
      maxLength: 254,
      description: 'A new email counts as verified.',
    }),
  })
  .refine(hasValue, { message: 'Send at least one of fullName, email, phone, dateOfBirth' })
  .openapi('UpdateUserRequest');
export type UpdateUserBody = z.infer<typeof updateUserBodySchema>;

export const changeUserCinemaBodySchema = z
  .object({ cinemaId: z.uuid().toLowerCase() })
  .openapi('ChangeUserCinemaRequest');
export type ChangeUserCinemaBody = z.infer<typeof changeUserCinemaBodySchema>;

export const changeUserRoleBodySchema = z
  .object({
    role: z.enum(ROLES),
    cinemaId: z
      .uuid()
      .toLowerCase()
      .optional()
      .describe(
        'Required when entering a cinema role. Omit to keep the current cinema between staff and manager, or clear it for admin/customer.',
      ),
  })
  .openapi('ChangeUserRoleRequest');
export type ChangeUserRoleBody = z.infer<typeof changeUserRoleBodySchema>;

/** The body may be left out. */
export const banUserBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .max(500)
      .refine((value) => !value.includes('\0'), 'Must not contain a NUL character')
      .transform((value) => value || undefined)
      .optional()
      .openapi({
        type: 'string',
        maxLength: 500,
        description: 'Kept in the audit log. The user does not see it.',
      }),
  })
  .openapi('BanUserRequest')
  .optional();
export type BanUserBody = z.infer<typeof banUserBodySchema>;

const userAdminDtoSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    fullName: z.string(),
    phone: z.string().nullable(),
    dateOfBirth: z.iso.date().nullable(),
    role: z.enum(ROLES),
    cinemaId: z.uuid().nullable(),
    status: z.enum(USER_STATUSES),
    emailVerified: z.boolean(),
    hasPassword: z.boolean(),
    providers: z.array(z.enum(AUTH_PROVIDERS)).openapi({ example: ['google', 'password'] }),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('UserAdmin');
type UserAdminDto = z.infer<typeof userAdminDtoSchema>;

export const userAdminResponseSchema = successResponseSchema(
  userAdminDtoSchema,
  'UserAdminResponse',
);
export type UserAdminResponse = z.infer<typeof userAdminResponseSchema>;

export const userAdminPageResponseSchema = paginatedResponseSchema(
  userAdminDtoSchema,
  'UserAdminPage',
);
export type UserAdminPageResponse = z.infer<typeof userAdminPageResponseSchema>;

export function toUserAdminDto(user: AdminUser): UserAdminDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    dateOfBirth: user.dateOfBirth,
    role: user.role,
    cinemaId: user.cinemaId,
    status: user.status,
    emailVerified: user.emailVerifiedAt !== null,
    hasPassword: user.providers.includes('password'),
    providers: user.providers,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
