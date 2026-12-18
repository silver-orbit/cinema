import { UsersIcon } from 'lucide-react';
import type { AdminModule } from '@/features/admin/admin-module';

export const usersModule: AdminModule = {
  path: 'users',
  label: 'Users',
  description: 'Browse customer and employee accounts, roles and account statuses.',
  icon: UsersIcon,
  permission: 'users:read',
  lazy: () =>
    import('@/features/users/users-page').then((m) => ({
      Component: m.UsersPage,
    })),
  children: [
    {
      path: ':id',
      lazy: () =>
        import('@/features/users/user-detail-page').then((m) => ({
          Component: m.UserDetailPage,
        })),
    },
  ],
};
