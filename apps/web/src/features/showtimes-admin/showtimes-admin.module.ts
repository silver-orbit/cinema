import { CalendarClockIcon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const showtimesAdminModule: AdminModule = {
  path: 'showtimes',
  label: tKey('Showtimes', 'admin'),
  description: tKey('Schedule, publish and cancel screenings.', 'admin'),
  icon: CalendarClockIcon,
  permission: 'showtimes:read',
  lazy: () =>
    import('@/features/showtimes-admin/showtimes-admin-page').then((m) => ({
      Component: m.ShowtimesAdminPage,
    })),
};

export const showtimeDetailRoute: AdminRoute = {
  path: 'showtimes/:id',
  label: tKey('Screening', 'admin'),
  permission: 'showtimes:read',
  lazy: () =>
    import('@/features/showtimes-admin/showtime-detail-page').then((m) => ({
      Component: m.ShowtimeDetailPage,
    })),
};
