import type { Role } from './roles';

/** `resource:action`. Sprint 1 permissions; a permission takes effect on routes that check it. */
export const PERMISSIONS = [
  'profile:read',
  'profile:update',
  'users:read',
  'users:create',
  'users:update',
  'users:update-role',
  'users:ban',
  'audit-logs:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Every signed-in user reads and edits their own profile. */
const PROFILE_PERMISSIONS = ['profile:read', 'profile:update'] as const satisfies Permission[];

/** Which cinemas a permission reaches is not listed here: it follows the role (see `CINEMA_ROLES`). */
export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  customer: PROFILE_PERMISSIONS,
  staff: PROFILE_PERMISSIONS,
  manager: PROFILE_PERMISSIONS,
  admin: PERMISSIONS,
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
