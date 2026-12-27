import type { AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const cinemaConcessionsRoute: AdminRoute = {
  path: 'cinemas/:id/concessions',
  label: tKey('Cinema concessions', 'admin'),
  permission: 'concessions:read',
  lazy: () =>
    import('@/features/concessions/cinema-concessions-page').then((m) => ({
      Component: m.CinemaConcessionsPage,
    })),
};
