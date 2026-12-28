import type { Role } from './roles';

const OPERATIONAL_READ = [
  'cinemas:read',
  'rooms:read',
  'layouts:read',
  'seat-types:read',
  'movies:read',
  'movie-versions:read',
  'showtimes:read',
  'prices:read',
  'concessions:read',
] as const;
/** Work at the cinema: the door, the counter and refund transfers. */
const CINEMA_OPERATIONS = ['tickets:check-in', 'counter:serve', 'refunds:process'] as const;
export const PERMISSIONS = [
  ...OPERATIONAL_READ,
  ...CINEMA_OPERATIONS,
  'orders:read',
  'reports:read',
  'payments:reconcile',
  'cinemas:manage',
  'rooms:manage',
  'layouts:manage',
  'seat-types:manage',
  'seats:manage',
  'movies:manage',
  'movie-versions:manage',
  'showtimes:manage',
  'price-lists:manage',
  'concessions:manage',
  'users:update-cinema',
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
  staff: [...OPERATIONAL_READ, ...CINEMA_OPERATIONS],
  manager: [
    ...OPERATIONAL_READ,
    ...CINEMA_OPERATIONS,
    'showtimes:manage',
    'orders:read',
    'reports:read',
  ],
  admin: PERMISSIONS,
};

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
