import type { Role } from './roles';

/** `resource:action`. Sprint 1 permissions; a permission takes effect on routes that check it. */
export const PERMISSIONS = [
  'users:read',
  'users:create',
  'users:update',
  'users:update-role',
  'users:ban',
  'audit-logs:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Which cinemas a permission reaches is not listed here: it follows the role (see `CINEMA_ROLES`). */
export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  customer: [],
  staff: [],
  manager: [],
  admin: PERMISSIONS,
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
