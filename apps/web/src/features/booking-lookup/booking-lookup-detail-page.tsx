import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, Loader2Icon, OctagonXIcon, RotateCwIcon, TicketXIcon } from 'lucide-react';
import { useCallback, useEffect } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { CheckoutBillCard } from '@/features/checkout/checkout-bill-card';
import { ElectronicTicketsPanel, useResendOrderTickets } from '@/features/tickets';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDateTime } from '@/lib/format';
import { clearBookingLookupCache, useGuestBookingLookupDetail } from './booking-lookup.api';
import {
  getOrderStatusBadge,
  isLookupOrderNotFoundError,
  isLookupSessionExpiredError,
  isValidOrderId,
} from './booking-lookup.schema';

type DetailLocationState = {
  fromPage?: number;
  sessionExpiresAt?: string | null;
} | null;

function DetailSkeleton() {
  return (
    <div aria-label="Loading booking details" aria-busy="true" className="space-y-6">
      <div className="space-y-3 rounded-2xl border border-white/10 bg-surface p-6">
        <Skeleton className="h-5 w-28" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="space-y-4 rounded-2xl border border-white/10 bg-surface p-6">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function BookingLookupDetailPage() {
  const { orderId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const state = location.state as DetailLocationState;
  const fromPage = typeof state?.fromPage === 'number' && state.fromPage > 1 ? state.fromPage : 1;
  const backToListPath = fromPage > 1 ? `/tickets?page=${fromPage}` : '/tickets';

  const validId = isValidOrderId(orderId);
  const detailQuery = useGuestBookingLookupDetail(validId ? orderId : undefined, {
    enabled: validId,
  });
  const resendMutation = useResendOrderTickets();

  const clearLookupCache = useCallback(() => {
    clearBookingLookupCache(queryClient);
  }, [queryClient]);

  const handleSessionExpired = useCallback(() => {
    clearLookupCache();
    navigate('/tickets', { replace: true, state: { sessionExpired: true } });
  }, [clearLookupCache, navigate]);

  const handleStartOver = useCallback(() => {
    clearLookupCache();
    navigate('/tickets', { replace: true, state: { startOver: true } });
  }, [clearLookupCache, navigate]);

  // Immediately clear cached booking/QR data and return to verification if the lookup cookie expires.
  useEffect(() => {
    if (detailQuery.isError && isLookupSessionExpiredError(detailQuery.error)) {
      handleSessionExpired();
    }
  }, [detailQuery.isError, detailQuery.error, handleSessionExpired]);

  if (!validId) {
    return (
      <Container className={cn(headerOffset, 'pb-12 lg:pb-16')}>
        <div className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-2xl border border-white/10 bg-surface px-6 py-12 text-center">
          <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
            <TicketXIcon className="size-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-foreground">Booking not found</h1>
            <p className="text-sm text-muted-foreground">
              This booking link is invalid. Return to guest lookup to view your bookings.
            </p>
          </div>
          <Button asChild>
            <Link to="/tickets">Back to guest lookup</Link>
          </Button>
        </div>
      </Container>
    );
  }

  // While redirecting on 401 session expiry, render nothing so stale booking/QR data never flashes.
  if (detailQuery.isError && isLookupSessionExpiredError(detailQuery.error)) {
    return null;
  }

  const detail = detailQuery.data?.data;

  return (
    <Container className={cn(headerOffset, 'pb-12 lg:pb-16')}>
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
            <Link to={backToListPath}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              Back to bookings
            </Link>
          </Button>

          <Button type="button" variant="outline" size="sm" onClick={handleStartOver}>
            Change email / Start over
          </Button>
        </div>

        {detailQuery.isPending ? (
          <DetailSkeleton />
        ) : detailQuery.isError ? (
          isLookupOrderNotFoundError(detailQuery.error) ? (
            <section
              aria-label="Booking not found"
              className="flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-surface px-6 py-12 text-center"
            >
              <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
                <TicketXIcon className="size-6" aria-hidden="true" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h1 className="text-xl font-extrabold text-foreground">Booking not found</h1>
                <p className="text-sm text-muted-foreground">
                  This booking could not be found in your verified guest session. Guest lookup only
                  displays guest bookings linked to your verified email.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <Button asChild variant="outline">
                  <Link to={backToListPath}>Back to bookings</Link>
                </Button>
                <Button type="button" onClick={handleStartOver}>
                  Start new lookup
                </Button>
              </div>
            </section>
          ) : (
            <section
              aria-label="Booking load error"
              className="space-y-4 rounded-2xl border border-white/10 bg-surface p-6 sm:p-8"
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
                  <Link to={backToListPath}>Back to bookings</Link>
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
                        getOrderStatusBadge(detail.status).className,
                      )}
                    >
                      {getOrderStatusBadge(detail.status).label}
                    </span>
                    <span className="rounded-md border border-white/10 bg-panel px-2.5 py-0.5 font-mono text-xs font-semibold text-foreground">
                      {detail.bookingCode}
                    </span>
                  </div>
                  <h1 className="text-2xl font-extrabold tracking-tight break-words text-foreground sm:text-3xl">
                    {detail.screening.movieTitle}
                  </h1>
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

            {/* Shared electronic ticket viewer & resend control (#233 / #254) */}
            <ElectronicTicketsPanel
              key={detail.orderId}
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
              onSessionExpired={handleSessionExpired}
              onRefresh={() => void detailQuery.refetch()}
              isRefreshing={detailQuery.isFetching}
            />

            {/* Snapshot bill breakdown */}
            <CheckoutBillCard checkout={detail} />
          </div>
        ) : null}
      </div>
    </Container>
  );
}
