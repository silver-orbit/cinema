import type { AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const cinemaRoomsRoute: AdminRoute = {
  path: 'cinemas/:id/rooms',
  label: tKey('Rooms', 'admin'),
  permission: 'rooms:read',
  lazy: () =>
    import('@/features/rooms/rooms-page').then((m) => ({
      Component: m.RoomsPage,
    })),
};
