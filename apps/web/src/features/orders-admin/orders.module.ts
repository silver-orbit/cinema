import { ReceiptTextIcon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const ordersModule: AdminModule = {
  path: 'orders',
  label: tKey('Orders', 'admin'),
  description: tKey('Browse bookings and payment status.', 'admin'),
  icon: ReceiptTextIcon,
  permission: 'showtimes:read',
  // Provisional until #214 publishes order/report permissions.
  roles: ['manager', 'admin'],
  lazy: () =>
    import('@/features/orders-admin/orders-admin-page').then((m) => ({
      Component: m.OrdersAdminPage,
    })),
};

export const orderDetailRoute: AdminRoute = {
  path: 'orders/:id',
  label: tKey('Order', 'admin'),
  permission: 'showtimes:read',
  // Provisional until #214 publishes order/report permissions.
  roles: ['manager', 'admin'],
  lazy: () =>
    import('@/features/orders-admin/order-detail-page').then((m) => ({
      Component: m.OrderDetailPage,
    })),
};
