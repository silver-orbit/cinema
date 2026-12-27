import type { AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const roomLayoutRoute: AdminRoute = {
  path: 'rooms/:roomId/layout',
  label: tKey('Seat layout', 'admin'),
  permission: 'layouts:read',
  lazy: () =>
    import('@/features/room-layouts/layout-editor-page').then((m) => ({
      Component: m.LayoutEditorPage,
    })),
};
