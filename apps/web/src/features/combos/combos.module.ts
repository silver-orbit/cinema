import { PopcornIcon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';

export const combosModule: AdminModule = {
  path: 'combos',
  label: 'Combos',
  description: 'Manage food and beverage combo catalog items and default VND prices.',
  icon: PopcornIcon,
  permission: 'combos:read',
  lazy: () =>
    import('@/features/combos/combos-page').then((m) => ({
      Component: m.CombosPage,
    })),
};
