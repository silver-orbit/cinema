import { CreditCardIcon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';

export const paymentsModule: AdminModule = {
  path: 'payments',
  label: 'Payments',
  description: 'Reconcile payments and track refunds.',
  icon: CreditCardIcon,
  permission: 'showtimes:read',
  // Provisional until #214 publishes payment permissions.
  roles: ['admin'],
  lazy: () =>
    import('@/features/payments-admin/payments-admin-page').then((m) => ({
      Component: m.PaymentsAdminPage,
    })),
};

export const paymentDetailRoute: AdminRoute = {
  path: 'payments/:orderId',
  label: 'Payment',
  permission: 'showtimes:read',
  // Provisional until #214 publishes payment permissions.
  roles: ['admin'],
  lazy: () =>
    import('@/features/payments-admin/payment-detail-page').then((m) => ({
      Component: m.PaymentDetailPage,
    })),
};
