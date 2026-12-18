import { ScrollTextIcon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';

export const auditLogsModule: AdminModule = {
  path: 'audit-logs',
  label: 'Audit logs',
  description: 'Inspect employee actions, resource changes and request metadata.',
  icon: ScrollTextIcon,
  permission: 'audit-logs:read',
  lazy: () =>
    import('@/features/audit-logs/audit-logs-page').then((m) => ({
      Component: m.AuditLogsPage,
    })),
};
