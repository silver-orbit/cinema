import type { RouteObject } from 'react-router';
import { PageLoading } from '@/components/page-loading';
import { AccountLoading } from '@/features/account/account-loading';
import { RequireAuth } from '@/features/auth/require-auth';
import { Forbidden } from '@/features/public/forbidden';
import { NotFound } from '@/features/public/not-found';
import { RouteError } from '@/features/public/route-error';
import { AdminLayout } from '@/layouts/admin-layout';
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
          {
            path: 'login',
            lazy: () =>
              import('@/features/auth/auth-page').then((m) => ({ Component: m.AuthPage })),
          },
          {
            path: 'register',
            lazy: () =>
              import('@/features/auth/auth-page').then((m) => ({ Component: m.AuthPage })),
          },
          {
            path: 'forgot-password',
            lazy: () =>
              import('@/features/auth/forgot-password').then((m) => ({
                Component: m.ForgotPassword,
              })),
          },
          {
            path: 'verify-email',
            lazy: () =>
              import('@/features/auth/verify-email-page').then((m) => ({
                Component: m.VerifyEmailPage,
              })),
          },
          {
            element: <RequireAuth roles={['customer']} fallback={<AccountLoading />} />,
            children: [
              {
                path: 'account',
                lazy: () =>
                  import('@/features/account/account-layout').then((m) => ({
                    Component: m.AccountLayout,
                  })),
                children: [
                  {
                    index: true,
                    lazy: () =>
                      import('@/features/account/profile-page').then((m) => ({
                        Component: m.AccountProfilePage,
                      })),
                  },
                  {
                    path: 'security',
                    lazy: () =>
                      import('@/features/account/security-page').then((m) => ({
                        Component: m.AccountSecurityPage,
                      })),
                  },
                ],
              },
            ],
          },
          { path: '403', Component: Forbidden },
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
        element: <RequireAuth permission="users:read" />,
        children: [{ path: '/admin', Component: AdminLayout }],
      },
      {
        element: <RequireAuth roles={['staff', 'manager', 'admin']} />,
        children: [{ path: '/staff', Component: StaffLayout }],
      },
    ],
  },
];
