import type { Role } from '@repo/contracts';
import { CalendarCheckIcon, ScanLineIcon, ShoppingBagIcon } from 'lucide-react';
import type { StaffModule } from '@/features/staff/staff-module';

const STAFF_ROLES: readonly Role[] = ['staff', 'manager', 'admin'];

/**
 * The only list a new staff page appends to — routes, sidebar and the overview
 * are built from it. To mount a page (#227, #228, …): add a module here, or swap
 * a placeholder's `lazy` for the real page; nest detail pages via `children`.
 */
export const staffModules: StaffModule[] = [
  {
    path: 'counter',
    label: 'Counter',
    description: 'Look up bookings and hand out tickets and concessions.',
    icon: ShoppingBagIcon,
    roles: STAFF_ROLES,
    lazy: () =>
      import('@/features/staff/staff-placeholder-page').then((m) => ({
        Component: m.CounterPage,
      })),
  },
  {
    path: 'check-in',
    label: 'Check-in',
    description: 'Scan tickets and check guests in.',
    icon: ScanLineIcon,
    roles: STAFF_ROLES,
    lazy: () =>
      import('@/features/staff/check-in/check-in-page').then((m) => ({
        Component: m.CheckInPage,
      })),
  },
  {
    path: 'showtimes',
    label: 'Attendance',
    description: 'Screening attendance by business date.',
    icon: CalendarCheckIcon,
    roles: STAFF_ROLES,
    lazy: () =>
      import('@/features/staff/staff-showtimes-page').then((m) => ({
        Component: m.StaffShowtimesPage,
      })),
    children: [
      {
        path: ':id/attendance',
        lazy: () =>
          import('@/features/staff/attendance/attendance-page').then((m) => ({
            Component: m.AttendancePage,
          })),
      },
    ],
  },
];

export function visibleStaffModules(role: Role): StaffModule[] {
  return staffModules.filter((m) => m.roles.includes(role));
}

export function canEnterStaff(role: Role): boolean {
  return visibleStaffModules(role).length > 0;
}
