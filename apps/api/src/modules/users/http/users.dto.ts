import { ROLES } from '@repo/contracts';
import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
// Direct import to avoid an auth ↔ users cycle through the auth barrel.
import { AUTH_PROVIDERS } from '@/modules/auth/model/auth.model';
import { z } from '@/openapi/zod';
import { USER_SORT_FIELDS, USER_STATUSES } from '../model/users.model';
import type { AdminUser } from '../services/users.service';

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

const userAdminDtoSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    fullName: z.string(),
    phone: z.string().nullable(),
    dateOfBirth: z.iso.date().nullable(),
    role: z.enum(ROLES),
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
    status: user.status,
    emailVerified: user.emailVerifiedAt !== null,
    hasPassword: user.providers.includes('password'),
    providers: user.providers,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
