import { ArmchairIcon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const seatTypesModule: AdminModule = {
  path: 'seat-types',
  label: tKey('Seat types', 'admin'),
  description: tKey('Manage seat type codes, cell widths and occupancy.', 'admin'),
  icon: ArmchairIcon,
  permission: 'seat-types:read',
  lazy: () =>
    import('@/features/seat-types/seat-types-page').then((m) => ({
      Component: m.SeatTypesPage,
    })),
};
