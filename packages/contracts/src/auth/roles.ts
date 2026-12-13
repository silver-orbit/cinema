/** The four fixed roles. There is no role table: permissions come from `ROLE_PERMISSIONS`. */
export const ROLES = ['customer', 'staff', 'manager', 'admin'] as const;
export type Role = (typeof ROLES)[number];

/** Roles that work at one cinema; `users.cinema_id` is set exactly for them. */
export const CINEMA_ROLES = ['staff', 'manager'] as const satisfies readonly Role[];
export type CinemaRole = (typeof CINEMA_ROLES)[number];

export function isCinemaRole(role: Role): role is CinemaRole {
  return (CINEMA_ROLES as readonly Role[]).includes(role);
}
