import { can, type Permission, type Role } from '@repo/contracts';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';
import { auditLogsModule } from '@/features/audit-logs/audit-logs.module';
import { cinemaDetailRoute, cinemasModule } from '@/features/cinemas/cinemas.module';
import { cinemaConcessionsRoute } from '@/features/concessions/cinema-concessions.route';
import { concessionsModule } from '@/features/concessions/concessions.module';
import {
  movieDetailRoute,
  movieNewRoute,
  moviesModule,
  movieVersionsRoute,
} from '@/features/movies/movies.module';
import { orderDetailRoute, ordersModule } from '@/features/orders-admin/orders.module';
import {
  priceListDetailRoute,
  priceListNewRoute,
  pricingModule,
} from '@/features/pricing/pricing.module';
import {
  reconciliationDetailRoute,
  reconciliationsModule,
} from '@/features/reconciliations/reconciliations.module';
import { reportsModule } from '@/features/reports/reports.module';
import { roomLayoutRoute } from '@/features/room-layouts/room-layout.route';
import { cinemaRoomsRoute } from '@/features/rooms/rooms.route';
import {
  showtimeDetailRoute,
  showtimesAdminModule,
} from '@/features/showtimes-admin/showtimes-admin.module';
import { seatTypesModule } from '@/features/seat-types/seat-types.module';
import { userNewRoute, usersModule } from '@/features/users/users.module';

/** The only list a new admin page appends to. Routes and nav are built from it. */
export const adminModules: AdminModule[] = [
  seatTypesModule,
  auditLogsModule,
  usersModule,
  moviesModule,
  cinemasModule,
  concessionsModule,
  showtimesAdminModule,
  pricingModule,
  ordersModule,
  reconciliationsModule,
  reportsModule,
];

/** Hidden admin pages (no sidebar/overview entry); their permission guards the URL only. */
export const adminRoutes: AdminRoute[] = [
  roomLayoutRoute,
  userNewRoute,
  movieNewRoute,
  movieDetailRoute,
  movieVersionsRoute,
  cinemaDetailRoute,
  cinemaConcessionsRoute,
  cinemaRoomsRoute,
  showtimeDetailRoute,
  priceListNewRoute,
  priceListDetailRoute,
  orderDetailRoute,
  reconciliationDetailRoute,
];

/** Modules the role is allowed to open (drives the sidebar and overview). */
export function visibleAdminModules(role: Role): AdminModule[] {
  return adminModules.filter(
    (m) => can(role, m.permission) && (!m.roles || m.roles.includes(role)),
  );
}

/** Whether the role may enter /admin at all. */
export function canEnterAdmin(role: Role): boolean {
  return visibleAdminModules(role).length > 0;
}

/** Permissions any of which grants access to the admin area. */
export function adminEntryPermissions(): Permission[] {
  return adminModules.map((m) => m.permission);
}
