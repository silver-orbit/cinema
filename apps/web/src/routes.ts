import type { RouteObject } from 'react-router';
import { PageLoading } from '@/components/page-loading';
import { NotFound } from '@/features/public/not-found';
import { RouteError } from '@/features/public/route-error';
import { AdminLayout } from '@/layouts/admin-layout';
import { AuthLayout } from '@/layouts/auth-layout';
import { MainLayout } from '@/layouts/main-layout';
import { StaffLayout } from '@/layouts/staff-layout';

// Layouts load eagerly; pages load lazily so each page becomes its own chunk.
export const routes: RouteObject[] = [
  {
    ErrorBoundary: RouteError,
    HydrateFallback: PageLoading,
    children: [
      {
        path: '/',
        Component: MainLayout,
        children: [
          {
            index: true,
            lazy: () => import('@/features/public/home').then((m) => ({ Component: m.Home })),
          },
          ...(import.meta.env.DEV
            ? [
                {
                  path: 'dev/ui',
                  lazy: () =>
                    import('@/features/dev/ui-demo').then((m) => ({ Component: m.UiDemo })),
                },
              ]
            : []),
          { path: '*', Component: NotFound },
        ],
      },
      {
        Component: AuthLayout,
        children: [
          {
            path: '/login',
            lazy: () => import('@/features/auth/login').then((m) => ({ Component: m.Login })),
          },
        ],
      },
      { path: '/admin', Component: AdminLayout },
      { path: '/staff', Component: StaffLayout },
    ],
  },
];
