import { ScaleIcon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const reconciliationsModule: AdminModule = {
  path: 'reconciliations',
  label: tKey('Reconciliations', 'admin'),
  description: tKey('Review payment discrepancies and close reconciliation cases.', 'admin'),
  icon: ScaleIcon,
  permission: 'payments:reconcile',
  roles: ['admin'],
  lazy: () =>
    import('@/features/reconciliations/reconciliations-page').then((m) => ({
      Component: m.ReconciliationsPage,
    })),
};

export const reconciliationDetailRoute: AdminRoute = {
  path: 'reconciliations/:id',
  label: tKey('Reconciliation', 'admin'),
  permission: 'payments:reconcile',
  roles: ['admin'],
  lazy: () =>
    import('@/features/reconciliations/reconciliation-detail-page').then((m) => ({
      Component: m.ReconciliationDetailPage,
    })),
};
