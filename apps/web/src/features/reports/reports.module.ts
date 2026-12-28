import { BarChart3Icon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const reportsModule: AdminModule = {
  path: 'reports',
  label: tKey('Reports', 'admin'),
  description: tKey('Revenue, tickets and occupancy.', 'admin'),
  icon: BarChart3Icon,
  permission: 'showtimes:read',
  // Provisional until #214 publishes order/report permissions.
  roles: ['manager', 'admin'],
  lazy: () => import('@/features/reports/reports-page').then((m) => ({ Component: m.ReportsPage })),
};
