import { Building2Icon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const cinemasModule: AdminModule = {
  path: 'cinemas',
  label: tKey('Cinemas', 'admin'),
  description: tKey(
    'Create, edit, activate, deactivate or close cinemas and open their rooms.',
    'admin',
  ),
  icon: Building2Icon,
  permission: 'cinemas:read',
  lazy: () =>
    import('@/features/cinemas/cinemas-page').then((m) => ({
      Component: m.CinemasPage,
    })),
};

export const cinemaDetailRoute: AdminRoute = {
  path: 'cinemas/:id',
  label: tKey('Cinema details', 'admin'),
  permission: 'cinemas:read',
  lazy: () =>
    import('@/features/cinemas/cinema-detail-page').then((m) => ({
      Component: m.CinemaDetailPage,
    })),
};
