import { ReceiptTextIcon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';

export const ordersModule: AdminModule = {
  path: 'orders',
  label: 'Orders',
  description: 'Browse bookings and payment status.',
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
  label: 'Order',
  permission: 'showtimes:read',
  // Provisional until #214 publishes order/report permissions.
  roles: ['manager', 'admin'],
  lazy: () =>
    import('@/features/orders-admin/order-detail-page').then((m) => ({
      Component: m.OrderDetailPage,
    })),
};
