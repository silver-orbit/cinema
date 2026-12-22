import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftIcon,
  ExternalLinkIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  RotateCwIcon,
  TicketXIcon,
} from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { CheckoutBillCard } from '@/features/checkout/checkout-bill-card';
import { buildCheckoutPath } from '@/features/checkout/checkout.navigation';
import { ElectronicTicketsPanel, useResendOrderTickets } from '@/features/tickets';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDateTime } from '@/lib/format';
import { customerOrdersKeys, useCustomerOrder } from './customer-orders.api';
import {
  buildAccountOrdersPath,
  canContinueCheckout,
  getCustomerOrderStatusBadge,
  isOrderNotFoundError,
  isValidOrderId,
} from './customer-orders.helpers';

type OrderDetailLocationState = {
  fromPage?: number;
} | null;

function OrderDetailSkeleton() {
  return (
    <div aria-label="Loading booking details" aria-busy="true" className="space-y-6">
      <div className="space-y-3 rounded-2xl border border-border bg-panel p-6">
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="space-y-4 rounded-2xl border border-border bg-panel p-6">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function AccountOrderDetailPage() {
  const { orderId } = useParams();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { user, status } = useSession();

  const state = location.state as OrderDetailLocationState;
  const fromPage = typeof state?.fromPage === 'number' && state.fromPage > 1 ? state.fromPage : 1;
  const backPath = buildAccountOrdersPath(fromPage);

  const customerId = status === 'authenticated' && user?.role === 'customer' ? user.id : undefined;
  const validId = isValidOrderId(orderId);

  // Immediately wipe cached order detail & ticket data when switching accounts, switching orders, or unmounting.
  useEffect(() => {
    return () => {
      if (customerId && orderId) {
        queryClient.removeQueries({ queryKey: customerOrdersKeys.detail(customerId, orderId) });
      }
    };
  }, [customerId, orderId, queryClient]);

  const detailQuery = useCustomerOrder(
    { userId: customerId, orderId: validId ? orderId : undefined },
    { enabled: Boolean(customerId) && validId },
  );
  const resendMutation = useResendOrderTickets();

  if (!validId) {
    return (
      <section
        aria-label="Booking not found"
        className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-panel px-6 py-12 text-center"
      >
        <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
          <TicketXIcon className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-extrabold text-foreground">Booking not found</h2>
          <p className="text-sm text-muted-foreground">
            This booking link is invalid. Return to your booking history to open a valid booking.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to={backPath}>Back to bookings</Link>
        </Button>
      </section>
    );
  }

  const detail = detailQuery.data?.data;
  const showCheckoutContinuation = detail ? canContinueCheckout(detail) : false;

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
          <Link to={backPath}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Back to bookings
          </Link>
        </Button>
      </div>

      {!customerId || detailQuery.isPending ? (
        <OrderDetailSkeleton />
      ) : detailQuery.isError ? (
        isOrderNotFoundError(detailQuery.error) ? (
          <section
            aria-label="Booking not found"
            className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-panel px-6 py-12 text-center"
          >
            <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
              <TicketXIcon className="size-6" aria-hidden="true" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-lg font-extrabold text-foreground">Booking not found</h2>
              <p className="text-sm text-muted-foreground">
                This booking does not exist or does not belong to your account. Guest checkout
                bookings are not shown in customer account history.
              </p>
            </div>
            <Button asChild variant="outline">
              <Link to={backPath}>Back to bookings</Link>
            </Button>
          </section>
        ) : (
          <section
            aria-label="Booking load error"
            className="space-y-4 rounded-2xl border border-border bg-panel p-6 sm:p-8"
          >
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertTitle>Could not load booking details</AlertTitle>
              <AlertDescription className="text-error">
                {getErrorMessage(detailQuery.error)}
              </AlertDescription>
            </Alert>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={detailQuery.isFetching}
                aria-busy={detailQuery.isFetching || undefined}
                onClick={() => void detailQuery.refetch()}
              >
                {detailQuery.isFetching ? (
                  <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCwIcon className="size-4" aria-hidden="true" />
                )}
                Try again
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link to={backPath}>Back to bookings</Link>
              </Button>
            </div>
          </section>
        )
      ) : detail ? (
        <div className="space-y-6">
          {/* Booking summary header */}
          <header className="rounded-2xl border border-white/10 bg-surface p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold',
                      getCustomerOrderStatusBadge(detail.status).className,
                    )}
                  >
                    {getCustomerOrderStatusBadge(detail.status).label}
                  </span>
                  <span className="rounded-md border border-white/10 bg-panel px-2.5 py-0.5 font-mono text-xs font-semibold text-foreground">
                    {detail.bookingCode}
                  </span>
                </div>
                <h2 className="text-xl font-extrabold tracking-tight break-words text-foreground sm:text-2xl">
                  {detail.screening.movieTitle}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Placed {formatDateTime(detail.createdAt)}
                  {detail.paidAt ? ` · Paid ${formatDateTime(detail.paidAt)}` : ''}
                </p>
              </div>

              <div className="text-left sm:text-right">
                <p className="text-xs text-muted-foreground">Total ({detail.currency})</p>
                <p className="text-2xl font-extrabold text-primary tabular-nums">
                  {formatCurrency(detail.totalAmount)}
                </p>
              </div>
            </div>
          </header>

          {/* Checkout continuation for still-active pending / pending_payment orders */}
          {showCheckoutContinuation && (
            <Alert variant="info">
              <InfoIcon className="text-primary" aria-hidden="true" />
              <AlertTitle>
                {detail.status === 'pending'
                  ? 'Reservation still open'
                  : 'Payment is still in progress'}
              </AlertTitle>
              <AlertDescription className="space-y-3">
                <p>
                  {detail.status === 'pending'
                    ? 'You can continue to checkout to review, edit, cancel your pending reservation, or complete payment before the hold expires.'
                    : 'Continue to checkout to check the latest payment status or finish paying before the payment window closes.'}
                </p>
                <Button asChild size="sm">
                  <Link to={buildCheckoutPath(detail.orderId)}>
                    Continue to checkout
                    <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
                  </Link>
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {/* Shared electronic tickets viewer & resend control (#233 / #254) */}
          <ElectronicTicketsPanel
            key={`${customerId}:${detail.orderId}`}
            orderId={detail.orderId}
            bookingCode={detail.bookingCode}
            orderStatus={detail.status}
            screening={detail.screening}
            ticketsIssuedAt={detail.ticketsIssuedAt}
            tickets={detail.tickets}
            availableActions={detail.availableActions}
            onResendTickets={async (idempotencyKey) => {
              const res = await resendMutation.mutateAsync({
                orderId: detail.orderId,
                idempotencyKey,
              });
              return res.data;
            }}
            onRefresh={() => void detailQuery.refetch()}
            isRefreshing={detailQuery.isFetching}
          />

          {/* Snapshot bill breakdown (seats, concessions, 0 VND lines, snapshot total) */}
          <CheckoutBillCard checkout={detail} />
        </div>
      ) : null}
    </div>
  );
}
