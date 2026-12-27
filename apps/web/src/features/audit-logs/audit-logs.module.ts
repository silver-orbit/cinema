import { ScrollTextIcon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const auditLogsModule: AdminModule = {
  path: 'audit-logs',
  label: tKey('Audit logs', 'admin'),
  description: tKey('Inspect employee actions, resource changes and request metadata.', 'admin'),
  icon: ScrollTextIcon,
  permission: 'audit-logs:read',
  lazy: () =>
    import('@/features/audit-logs/audit-logs-page').then((m) => ({
      Component: m.AuditLogsPage,
    })),
};
