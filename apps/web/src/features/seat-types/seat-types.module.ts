import { ArmchairIcon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';

export const seatTypesModule: AdminModule = {
  path: 'seat-types',
  label: 'Seat types',
  description: 'Manage seat type codes, cell widths and occupancy.',
  icon: ArmchairIcon,
  permission: 'seat-types:read',
  lazy: () =>
    import('@/features/seat-types/seat-types-page').then((m) => ({
      Component: m.SeatTypesPage,
    })),
};
