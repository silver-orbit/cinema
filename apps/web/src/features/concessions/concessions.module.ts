import { PopcornIcon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const concessionsModule: AdminModule = {
  path: 'concessions',
  label: tKey('Concessions', 'admin'),
  description: tKey(
    'Manage food, drink and combo concession items and default VND prices.',
    'admin',
  ),
  icon: PopcornIcon,
  permission: 'concessions:read',
  lazy: () =>
    import('@/features/concessions/concessions-page').then((m) => ({
      Component: m.ConcessionsPage,
    })),
};
