import { useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  OctagonXIcon,
  RotateCwIcon,
  TicketIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { BookingSummaryCard, parsePageParam } from '@/features/bookings';
import { customerOrdersKeys, useCustomerOrders } from './customer-orders.api';
import { buildAccountOrderDetailPath, CUSTOMER_ORDERS_PAGE_SIZE } from './customer-orders.helpers';

function OrdersListSkeleton() {
  const { t } = useTranslation('account');

  return (
    <div aria-label={t('Loading booking history')} aria-busy="true" className="space-y-4">
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          className="space-y-4 rounded-2xl border border-border bg-surface/60 p-5 sm:p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-36" />
            </div>
            <Skeleton className="h-6 w-20 rounded-md" />
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-24" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AccountOrdersPage() {
  const { t } = useTranslation(['account', 'common']);
  const { user, status } = useSession();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePageParam(searchParams.get('page'));

  const customerId = status === 'authenticated' && user?.role === 'customer' ? user.id : undefined;

  // Ensure any previous account's order queries are removed when the signed-in user changes or signs out.
  useEffect(() => {
    return () => {
      if (customerId) {
        queryClient.removeQueries({ queryKey: customerOrdersKeys.byUser(customerId) });
      }
    };
  }, [customerId, queryClient]);

  const ordersQuery = useCustomerOrders(
    { userId: customerId, page, limit: CUSTOMER_ORDERS_PAGE_SIZE },
    { enabled: Boolean(customerId) },
  );

  const handlePageChange = (nextPage: number) => {
    setSearchParams(nextPage > 1 ? { page: String(nextPage) } : {});
  };

  const bookings = ordersQuery.data?.data ?? [];
  const meta = ordersQuery.data?.meta;

  return (
    <section
      aria-labelledby="account-orders-heading"
      className="space-y-6 rounded-2xl border border-border bg-panel p-5 sm:p-7"
    >
      <div className="space-y-1">
        <h2 id="account-orders-heading" className="text-lg font-bold text-foreground">
          {t('Booking history')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(
            'Bookings made with your account, newest first. Open any booking to view its snapshot bill and electronic tickets.',
          )}
        </p>
      </div>

      {!customerId || ordersQuery.isPending ? (
        <OrdersListSkeleton />
      ) : ordersQuery.isError ? (
        <div className="space-y-4">
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertTitle>{t('Could not load your booking history')}</AlertTitle>
            <AlertDescription className="text-error">
              {getErrorMessage(ordersQuery.error)}
            </AlertDescription>
          </Alert>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={ordersQuery.isFetching}
            aria-busy={ordersQuery.isFetching || undefined}
            onClick={() => void ordersQuery.refetch()}
          >
            {ordersQuery.isFetching ? (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCwIcon className="size-4" aria-hidden="true" />
            )}
            {t('Try again')}
          </Button>
        </div>
      ) : bookings.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-white/10 bg-surface/40 px-6 py-12 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
            <TicketIcon className="size-6" aria-hidden="true" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h3 className="text-base font-bold text-foreground">
              {page > 1 ? t('No bookings on this page') : t('No bookings yet')}
            </h3>
            <p className="text-sm text-muted-foreground">
              {page > 1
                ? t(
                    'There are no bookings on this page. Return to page 1 to see your recent bookings.',
                  )
                : t(
                    'You have not placed any bookings with this account yet. Bookings made as a guest without signing in are separate from your account history.',
                  )}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {page > 1 ? (
              <Button type="button" variant="outline" onClick={() => handlePageChange(1)}>
                {t('Back to page 1')}
              </Button>
            ) : (
              <Button asChild>
                <Link to="/showtimes">{t('Browse showtimes')}</Link>
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {meta && (
            <p className="text-xs text-muted-foreground">
              {t('Showing {{shown}} of {{total}} booking', {
                shown: bookings.length,
                total: meta.total,
                count: meta.total,
              })}
            </p>
          )}

          <div className="space-y-4">
            {bookings.map((booking) => (
              <BookingSummaryCard
                key={booking.orderId}
                booking={booking}
                fromPage={page}
                to={buildAccountOrderDetailPath(booking.orderId)}
                heading="h3"
                openLabel={t('View booking & checkout')}
              />
            ))}
          </div>

          {meta && meta.totalPages > 1 && (
            <nav
              aria-label={t('Booking history pagination')}
              className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5"
            >
              <p className="text-sm text-muted-foreground">
                <Trans
                  ns="account"
                  i18nKey="Page <current>{{page}}</current> of <total>{{totalPages}}</total>"
                  values={{ page: meta.page, totalPages: meta.totalPages }}
                  components={{
                    current: <span className="font-semibold text-foreground" />,
                    total: <span className="font-semibold text-foreground" />,
                  }}
                />
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!meta.hasPreviousPage || ordersQuery.isFetching}
                  onClick={() => handlePageChange(meta.page - 1)}
                >
                  <ChevronLeftIcon className="size-4" aria-hidden="true" />
                  {t('Previous')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!meta.hasNextPage || ordersQuery.isFetching}
                  onClick={() => handlePageChange(meta.page + 1)}
                >
                  {t('Next')}
                  <ChevronRightIcon className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </nav>
          )}
        </div>
      )}
    </section>
  );
}
