import type { Role } from '@repo/contracts';
import { BanknoteIcon, CalendarCheckIcon, ScanLineIcon, ShoppingBagIcon } from 'lucide-react';
import type { StaffModule } from '@/features/staff/staff-module';
import { tKey } from '@/i18n';

const STAFF_ROLES: readonly Role[] = ['staff', 'manager', 'admin'];

/**
 * The only list a new staff page appends to. Routes, sidebar and the overview
 * are built from it. Nest detail pages via `children`.
 */
export const staffModules: StaffModule[] = [
  {
    path: 'counter',
    label: tKey('Counter', 'staff'),
    description: tKey('Find bookings, print paper tickets and hand over concessions.', 'staff'),
    icon: ShoppingBagIcon,
    roles: STAFF_ROLES,
    lazy: () =>
      import('@/features/staff/counter/counter-page').then((m) => ({
        Component: m.CounterPage,
      })),
  },
  {
    path: 'check-in',
    label: tKey('Check-in', 'staff'),
    description: tKey('Scan tickets and check guests in.', 'staff'),
    icon: ScanLineIcon,
    roles: STAFF_ROLES,
    lazy: () =>
      import('@/features/staff/check-in/check-in-page').then((m) => ({
        Component: m.CheckInPage,
      })),
  },
  {
    path: 'showtimes',
    label: tKey('Attendance', 'staff'),
    description: tKey('Screening attendance by business date.', 'staff'),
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
  {
    path: 'refunds',
    label: tKey('Refunds', 'staff'),
    description: tKey('Review and process customer refund requests.', 'staff'),
    icon: BanknoteIcon,
    roles: STAFF_ROLES,
    lazy: () =>
      import('@/features/staff/refunds/staff-refunds-page').then((m) => ({
        Component: m.StaffRefundsPage,
      })),
    children: [
      {
        path: ':refundId',
        lazy: () =>
          import('@/features/staff/refunds/staff-refund-detail-page').then((m) => ({
            Component: m.StaffRefundDetailPage,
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
