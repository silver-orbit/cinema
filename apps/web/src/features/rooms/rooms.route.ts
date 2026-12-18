import type { AdminRoute } from '@/features/admin/admin-module';

export const cinemaRoomsRoute: AdminRoute = {
  path: 'cinemas/:id/rooms',
  label: 'Rooms',
  permission: 'rooms:read',
  lazy: () =>
    import('@/features/rooms/rooms-page').then((m) => ({
      Component: m.RoomsPage,
    })),
};
