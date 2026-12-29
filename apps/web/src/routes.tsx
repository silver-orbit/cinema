import type { RouteObject } from 'react-router';
import { PageLoading } from '@/components/page-loading';
import { AccountLoading } from '@/features/account/account-loading';
import { adminEntryPermissions, adminModules, adminRoutes } from '@/features/admin/admin-modules';
import { RequireAuth } from '@/features/auth/require-auth';
import { staffModules } from '@/features/staff/staff-modules';
import { Forbidden } from '@/features/public/forbidden';
import { NotFound } from '@/features/public/not-found';
import { RouteError } from '@/features/public/route-error';
import { loadNamespace, type LazyNamespace } from '@/i18n';
import { MainLayout } from '@/layouts/main-layout';

async function withText<T>(page: Promise<T>, ...namespaces: LazyNamespace[]): Promise<T> {
  const [loaded] = await Promise.all([page, ...namespaces.map(loadNamespace)]);
  return loaded;
}

// Pages load lazily so each becomes its own chunk. The admin and staff areas also bring their
// layout and translations, which keeps both out of the first download.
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
            path: 'cinemas',
            lazy: () =>
              import('@/features/public/cinemas-page').then((m) => ({
                Component: m.CinemasPage,
              })),
          },
          {
            path: 'cinemas/:slug',
            lazy: () =>
              import('@/features/public/cinema-detail-page').then((m) => ({
                Component: m.CinemaDetailPage,
              })),
          },
          {
            path: 'about',
            lazy: () =>
              import('@/features/public/info-pages').then((m) => ({
                Component: m.AboutPage,
              })),
          },
          {
            path: 'terms',
            lazy: () =>
              import('@/features/public/info-pages').then((m) => ({
                Component: m.TermsPage,
              })),
          },
          {
            path: 'privacy',
            lazy: () =>
              import('@/features/public/info-pages').then((m) => ({
                Component: m.PrivacyPage,
              })),
          },
          {
            path: 'support',
            lazy: () =>
              import('@/features/public/info-pages').then((m) => ({
                Component: m.SupportPage,
              })),
          },
          {
            path: 'login',
            lazy: () =>
              withText(import('@/features/auth/auth-page'), 'account').then((m) => ({
                Component: m.AuthPage,
              })),
          },
          {
            path: 'register',
            lazy: () =>
              withText(import('@/features/auth/auth-page'), 'account').then((m) => ({
                Component: m.AuthPage,
              })),
          },
          {
            path: 'forgot-password',
            lazy: () =>
              withText(import('@/features/auth/forgot-password'), 'account').then((m) => ({
                Component: m.ForgotPassword,
              })),
          },
          {
            path: 'verify-email',
            lazy: () =>
              withText(import('@/features/auth/verify-email-page'), 'account').then((m) => ({
                Component: m.VerifyEmailPage,
              })),
          },
          {
            element: <RequireAuth roles={['customer']} fallback={<AccountLoading />} />,
            children: [
              {
                path: 'account',
                lazy: () =>
                  withText(import('@/features/account/account-layout'), 'account').then((m) => ({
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
                  {
                    path: 'orders',
                    lazy: () =>
                      import('@/features/account/account-orders-page').then((m) => ({
                        Component: m.AccountOrdersPage,
                      })),
                  },
                  {
                    path: 'orders/:orderId',
                    lazy: () =>
                      withText(
                        import('@/features/account/account-order-detail-page'),
                        'booking',
                      ).then((m) => ({
                        Component: m.AccountOrderDetailPage,
                      })),
                  },
                ],
              },
            ],
          },
          {
            path: 'movies',
            lazy: () =>
              import('@/features/movies/movies-page').then((m) => ({
                Component: m.MoviesPage,
              })),
          },
          {
            path: 'showtimes',
            lazy: () =>
              import('@/features/showtimes/showtimes-page').then((m) => ({
                Component: m.ShowtimesPage,
              })),
          },
          {
            path: 'movies/:slug',
            lazy: () =>
              import('@/features/movies/public-movie-detail-page').then((m) => ({
                Component: m.PublicMovieDetailPage,
              })),
          },
          {
            lazy: async () => {
              const [m] = await Promise.all([
                import('@/features/booking/booking-context'),
                loadNamespace('booking'),
              ]);
              return { Component: m.BookingLayout };
            },
            children: [
              {
                path: 'showtimes/:id/seats',
                lazy: () =>
                  import('@/features/seat-selection/seat-selection-page').then((m) => ({
                    Component: m.SeatSelectionPage,
                  })),
              },
              {
                path: 'showtimes/:id/concessions',
                lazy: () =>
                  import('@/features/order-wizard/order-wizard-page').then((m) => ({
                    Component: m.OrderWizardPage,
                  })),
              },
            ],
          },
          {
            path: 'checkout/return',
            lazy: async () => {
              const [m] = await Promise.all([
                import('@/features/checkout/checkout-return-page'),
                loadNamespace('booking'),
              ]);
              return { Component: m.CheckoutReturnPage };
            },
          },
          {
            path: 'checkout/cancel',
            lazy: async () => {
              const [m] = await Promise.all([
                import('@/features/checkout/checkout-return-page'),
                loadNamespace('booking'),
              ]);
              return { Component: m.CheckoutReturnPage };
            },
          },
          {
            path: 'checkout/:orderId',
            lazy: async () => {
              const [m] = await Promise.all([
                import('@/features/checkout/checkout-page'),
                loadNamespace('booking'),
              ]);
              return { Component: m.CheckoutPage };
            },
          },
          {
            path: 'tickets',
            lazy: () =>
              withText(import('@/features/booking-lookup/booking-lookup-page'), 'account').then(
                (m) => ({
                  Component: m.BookingLookupPage,
                }),
              ),
          },
          {
            path: 'tickets/:orderId',
            lazy: () =>
              withText(
                import('@/features/booking-lookup/booking-lookup-detail-page'),
                'account',
                'booking',
              ).then((m) => ({
                Component: m.BookingLookupDetailPage,
              })),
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
        element: <RequireAuth anyPermission={adminEntryPermissions()} />,
        children: [
          {
            path: '/admin',
            lazy: async () => {
              const [m] = await Promise.all([
                import('@/layouts/admin-layout'),
                loadNamespace('admin'),
              ]);
              return { Component: m.AdminLayout };
            },
            children: [
              {
                index: true,
                lazy: () =>
                  import('@/features/admin/admin-overview').then((m) => ({
                    Component: m.AdminOverview,
                  })),
              },
              ...adminModules.map((m) => ({
                path: m.path,
                element: <RequireAuth permission={m.permission} roles={m.roles} />,
                children: [{ index: true, lazy: m.lazy }, ...(m.children ?? [])],
              })),
              ...adminRoutes.map((r) => ({
                path: r.path,
                element: <RequireAuth permission={r.permission} roles={r.roles} />,
                children: [{ index: true, lazy: r.lazy }],
              })),
            ],
          },
        ],
      },
      {
        element: <RequireAuth roles={['staff', 'manager', 'admin']} />,
        children: [
          {
            path: '/staff',
            lazy: async () => {
              const [m] = await Promise.all([
                import('@/layouts/staff-layout'),
                loadNamespace('staff'),
                // Order status, bank and ticket names shared with the customer pages.
                loadNamespace('account'),
              ]);
              return { Component: m.StaffLayout };
            },
            children: [
              {
                index: true,
                lazy: () =>
                  import('@/features/staff/staff-overview').then((m) => ({
                    Component: m.StaffOverview,
                  })),
              },
              ...staffModules.map((m) => ({
                path: m.path,
                element: <RequireAuth roles={[...m.roles]} />,
                children: [{ index: true, lazy: m.lazy }, ...(m.children ?? [])],
              })),
              { path: '*', Component: NotFound },
            ],
          },
        ],
      },
    ],
  },
];
