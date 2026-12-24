import type { BookingSummary } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  Loader2Icon,
  MapPinIcon,
  OctagonXIcon,
  RotateCwIcon,
  TicketIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatDateTime, formatTime } from '@/lib/format';
import { customerOrdersKeys, useCustomerOrders } from './customer-orders.api';
import {
  buildAccountOrderDetailPath,
  CUSTOMER_ORDERS_PAGE_SIZE,
  getCustomerOrderStatusBadge,
  parseOrdersPageParam,
} from './customer-orders.helpers';

function OrdersListSkeleton() {
  return (
    <div aria-label="Loading booking history" aria-busy="true" className="space-y-4">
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

function OrderSummaryCard({ booking, fromPage }: { booking: BookingSummary; fromPage: number }) {
  const statusBadge = getCustomerOrderStatusBadge(booking.status);

  return (
    <article className="rounded-2xl border border-white/10 bg-surface/70 transition-colors hover:border-primary/40">
      <Link
        to={buildAccountOrderDetailPath(booking.orderId)}
        state={{ fromPage }}
        className="group block p-5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-extrabold tracking-tight break-words text-foreground transition-colors group-hover:text-primary sm:text-lg">
              {booking.screening.movieTitle}
            </h3>
            <p className="text-xs text-muted-foreground">
              Booking code:{' '}
              <span className="font-mono font-semibold text-foreground">{booking.bookingCode}</span>
              {' · '}Placed {formatDateTime(booking.createdAt)}
            </p>
          </div>

          <span
            className={cn(
              'inline-flex shrink-0 items-center rounded-md border px-2.5 py-1 text-xs font-semibold',
              statusBadge.className,
            )}
          >
            {statusBadge.label}
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
          <div className="flex items-start gap-2">
            <MapPinIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Cinema &amp; room</dt>
              <dd className="font-semibold break-words text-foreground">
                {booking.screening.cinemaName} · {booking.screening.roomName}
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <CalendarDaysIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <dt className="text-xs text-muted-foreground">Showtime</dt>
              <dd className="flex flex-wrap items-center gap-x-2 font-semibold text-foreground">
                <span>{formatDate(booking.screening.startAt)}</span>
                <span className="inline-flex items-center gap-1 text-primary tabular-nums">
                  <ClockIcon className="size-3.5" aria-hidden="true" />
                  {formatTime(booking.screening.startAt)}
                </span>
              </dd>
            </div>
          </div>

          <div className="flex items-start gap-2 sm:justify-end">
            <div className="sm:text-right">
              <dt className="text-xs text-muted-foreground">Total ({booking.currency})</dt>
              <dd className="text-base font-extrabold text-primary tabular-nums">
                {formatCurrency(booking.totalAmount)}
              </dd>
            </div>
          </div>
        </dl>

        <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3.5 text-xs font-semibold text-primary">
          <span>
            {booking.status === 'paid'
              ? 'View booking & electronic tickets'
              : booking.status === 'pending' || booking.status === 'pending_payment'
                ? 'View booking & checkout'
                : 'View booking details'}
          </span>
          <ChevronRightIcon
            className="size-4 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>
      </Link>
    </article>
  );
}

export function AccountOrdersPage() {
  const { user, status } = useSession();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parseOrdersPageParam(searchParams.get('page'));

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
          Booking history
        </h2>
        <p className="text-sm text-muted-foreground">
          Bookings made with your account, newest first. Open any booking to view its snapshot bill
          and electronic tickets.
        </p>
      </div>

      {!customerId || ordersQuery.isPending ? (
        <OrdersListSkeleton />
      ) : ordersQuery.isError ? (
        <div className="space-y-4">
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertTitle>Could not load your booking history</AlertTitle>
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
            Try again
          </Button>
        </div>
      ) : bookings.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-white/10 bg-surface/40 px-6 py-12 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
            <TicketIcon className="size-6" aria-hidden="true" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h3 className="text-base font-bold text-foreground">
              {page > 1 ? 'No bookings on this page' : 'No bookings yet'}
            </h3>
            <p className="text-sm text-muted-foreground">
              {page > 1
                ? 'There are no bookings on this page. Return to page 1 to see your recent bookings.'
                : 'You have not placed any bookings with this account yet. Bookings made as a guest without signing in are separate from your account history.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {page > 1 ? (
              <Button type="button" variant="outline" onClick={() => handlePageChange(1)}>
                Back to page 1
              </Button>
            ) : (
              <Button asChild>
                <Link to="/showtimes">Browse showtimes</Link>
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {meta && (
            <p className="text-xs text-muted-foreground">
              Showing {bookings.length} of {meta.total} {meta.total === 1 ? 'booking' : 'bookings'}
            </p>
          )}

          <div className="space-y-4">
            {bookings.map((booking) => (
              <OrderSummaryCard key={booking.orderId} booking={booking} fromPage={page} />
            ))}
          </div>

          {meta && meta.totalPages > 1 && (
            <nav
              aria-label="Booking history pagination"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-5"
            >
              <p className="text-sm text-muted-foreground">
                Page <span className="font-semibold text-foreground">{meta.page}</span> of{' '}
                <span className="font-semibold text-foreground">{meta.totalPages}</span>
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
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!meta.hasNextPage || ordersQuery.isFetching}
                  onClick={() => handlePageChange(meta.page + 1)}
                >
                  Next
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
