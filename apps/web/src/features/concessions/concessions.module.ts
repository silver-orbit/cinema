import { PopcornIcon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';

export const concessionsModule: AdminModule = {
  path: 'concessions',
  label: 'Concessions',
  description: 'Manage food, drink and combo concession items and default VND prices.',
  icon: PopcornIcon,
  permission: 'concessions:read',
  lazy: () =>
    import('@/features/concessions/concessions-page').then((m) => ({
      Component: m.ConcessionsPage,
    })),
};
