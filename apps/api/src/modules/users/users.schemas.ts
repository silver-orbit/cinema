import { pageQuerySchema, sortQuerySchema } from '@/common/requests';
import { paginatedResponseSchema, successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';

export const USER_ROLES = ['customer', 'staff', 'manager', 'admin'] as const;
export const USER_STATUSES = ['active', 'banned'] as const;

/** Public view of a user: never exposes password_hash or tokens. */
export const userSchema = z
  .object({
    id: z.uuid(),
    email: z.email(),
    fullName: z.string(),
    phone: z.string().nullable(),
    role: z.enum(USER_ROLES),
    status: z.enum(USER_STATUSES),
    emailVerified: z.boolean(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .openapi('User');

export const listUsersQuerySchema = pageQuerySchema.extend({
  q: z.string().trim().min(1).max(100).optional(),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  sort: sortQuerySchema(['createdAt', 'email', 'fullName'], ['createdAt:desc']),
});

export const userResponseSchema = successResponseSchema(userSchema, 'UserResponse');
export const userPageSchema = paginatedResponseSchema(userSchema, 'UserPage');

export type User = z.infer<typeof userSchema>;
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;
