import { can, type Permission, type Role } from '@repo/contracts';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';
import { movieDetailRoute, movieNewRoute, moviesModule } from '@/features/movies/movies.module';
import { roomLayoutRoute } from '@/features/room-layouts/room-layout.route';
import { seatTypesModule } from '@/features/seat-types/seat-types.module';

/** The only list a new admin page appends to — routes and nav are built from it. */
export const adminModules: AdminModule[] = [seatTypesModule, moviesModule];

/** Hidden admin pages (no sidebar/overview entry); their permission guards the URL only. */
export const adminRoutes: AdminRoute[] = [roomLayoutRoute, movieNewRoute, movieDetailRoute];

/** Modules the role is allowed to open (drives the sidebar and overview). */
export function visibleAdminModules(role: Role): AdminModule[] {
  return adminModules.filter((m) => can(role, m.permission));
}

/** Whether the role may enter /admin at all. */
export function canEnterAdmin(role: Role): boolean {
  return visibleAdminModules(role).length > 0;
}

/** Permissions any of which grants access to the admin area. */
export function adminEntryPermissions(): Permission[] {
  return adminModules.map((m) => m.permission);
}
