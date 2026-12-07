import { ROLES } from '@repo/contracts';
import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import { USER_SORT_FIELDS, USER_STATUSES, type User } from '../model/users.model';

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
  sort: sortQuerySchema(USER_SORT_FIELDS, ['createdAt:desc']),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

const userDtoSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    emailVerified: z.boolean(),
    fullName: z.string(),
    phone: z.string().nullable(),
    dateOfBirth: z.iso.date().nullable(),
    role: z.enum(ROLES),
    status: z.enum(USER_STATUSES),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('User');
type UserDto = z.infer<typeof userDtoSchema>;

export const userResponseSchema = successResponseSchema(userDtoSchema, 'UserResponse');
export type UserResponse = z.infer<typeof userResponseSchema>;

export const userPageResponseSchema = paginatedResponseSchema(userDtoSchema, 'UserPage');
export type UserPageResponse = z.infer<typeof userPageResponseSchema>;

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    emailVerified: user.emailVerifiedAt !== null,
    fullName: user.fullName,
    phone: user.phone,
    dateOfBirth: user.dateOfBirth,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
