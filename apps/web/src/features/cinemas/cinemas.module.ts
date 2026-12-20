import { Building2Icon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';

export const cinemasModule: AdminModule = {
  path: 'cinemas',
  label: 'Cinemas',
  description: 'Create, edit, activate, deactivate or close cinemas and open their rooms.',
  icon: Building2Icon,
  permission: 'cinemas:read',
  lazy: () =>
    import('@/features/cinemas/cinemas-page').then((m) => ({
      Component: m.CinemasPage,
    })),
};

export const cinemaDetailRoute: AdminRoute = {
  path: 'cinemas/:id',
  label: 'Cinema details',
  permission: 'cinemas:read',
  lazy: () =>
    import('@/features/cinemas/cinema-detail-page').then((m) => ({
      Component: m.CinemaDetailPage,
    })),
};
