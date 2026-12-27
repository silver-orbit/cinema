import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, Loader2Icon, OctagonXIcon, RotateCwIcon, TicketXIcon } from 'lucide-react';
import { useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  BookingDetailHeader,
  isOrderNotFoundError,
  OrderCancellationPanel,
  OrderRefundsPanel,
} from '@/features/bookings';
import { CheckoutBillCard } from '@/features/checkout/checkout-bill-card';
import { isValidOrderId } from '@/features/checkout/checkout.navigation';
import { ElectronicTicketsPanel, useResendOrderTickets } from '@/features/tickets';
import { cn } from '@/lib/cn';
import {
  bookingLookupKeys,
  clearBookingLookupCache,
  endGuestBookingLookup,
  useGuestBookingLookupDetail,
} from './booking-lookup.api';
import { isLookupSessionExpiredError } from './booking-lookup.schema';

type DetailLocationState = {
  fromPage?: number;
} | null;

function DetailSkeleton() {
  const { t } = useTranslation('account');

  return (
    <div aria-label={t('Loading booking details')} aria-busy="true" className="space-y-6">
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
  const { t } = useTranslation(['account', 'common']);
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
  const resendMutation = useResendOrderTickets({ asGuest: true });

  const clearLookupCache = useCallback(() => {
    clearBookingLookupCache(queryClient);
  }, [queryClient]);

  const handleSessionExpired = useCallback(() => {
    clearLookupCache();
    navigate('/tickets', { replace: true, state: { sessionExpired: true } });
  }, [clearLookupCache, navigate]);

  const handleStartOver = useCallback(() => {
    endGuestBookingLookup();
    clearLookupCache();
    navigate('/tickets', { replace: true, state: { startOver: true } });
  }, [clearLookupCache, navigate]);

  const invalidateGuestBooking = useCallback(
    (updatedOrderId: string) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: bookingLookupKeys.detail(updatedOrderId),
        }),
        queryClient.invalidateQueries({
          queryKey: bookingLookupKeys.lists(),
        }),
      ]),
    [queryClient],
  );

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
            <h1 className="text-xl font-extrabold text-foreground">{t('Booking not found')}</h1>
            <p className="text-sm text-muted-foreground">
              {t('This booking link is invalid. Return to guest lookup to view your bookings.')}
            </p>
          </div>
          <Button asChild>
            <Link to="/tickets">{t('Back to guest lookup')}</Link>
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
              {t('Back to bookings')}
            </Link>
          </Button>

          <Button type="button" variant="outline" size="sm" onClick={handleStartOver}>
            {t('Change email / Start over')}
          </Button>
        </div>

        {detailQuery.isPending ? (
          <DetailSkeleton />
        ) : detailQuery.isError && !detail ? (
          isOrderNotFoundError(detailQuery.error) ? (
            <section
              aria-label={t('Booking not found')}
              className="flex flex-col items-center gap-4 rounded-2xl border border-white/10 bg-surface px-6 py-12 text-center"
            >
              <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
                <TicketXIcon className="size-6" aria-hidden="true" />
              </div>
              <div className="max-w-md space-y-1.5">
                <h1 className="text-xl font-extrabold text-foreground">{t('Booking not found')}</h1>
                <p className="text-sm text-muted-foreground">
                  {t(
                    'This booking could not be found in your verified guest session. Guest lookup only displays guest bookings linked to your verified email.',
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <Button asChild variant="outline">
                  <Link to={backToListPath}>{t('Back to bookings')}</Link>
                </Button>
                <Button type="button" onClick={handleStartOver}>
                  {t('Start new lookup')}
                </Button>
              </div>
            </section>
          ) : (
            <section
              aria-label={t('Booking load error')}
              className="space-y-4 rounded-2xl border border-white/10 bg-surface p-6 sm:p-8"
            >
              <Alert variant="error">
                <OctagonXIcon aria-hidden="true" />
                <AlertTitle>{t('Could not load booking details')}</AlertTitle>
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
                  {t('Try again')}
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <Link to={backToListPath}>{t('Back to bookings')}</Link>
                </Button>
              </div>
            </section>
          )
        ) : detail ? (
          <div className="space-y-6">
            <BookingDetailHeader booking={detail} heading="h1" />

            <OrderCancellationPanel
              key={`cancel:${detail.orderId}`}
              orderId={detail.orderId}
              orderStatus={detail.status}
              version={detail.version}
              cancellation={detail.cancellation}
              asGuest
              onOrderUpdated={() => invalidateGuestBooking(detail.orderId)}
              onSessionExpired={handleSessionExpired}
            />

            <OrderRefundsPanel
              key={`refunds:${detail.orderId}`}
              orderId={detail.orderId}
              refunds={detail.refunds ?? []}
              asGuest
              onOrderUpdated={() => invalidateGuestBooking(detail.orderId)}
              onSessionExpired={handleSessionExpired}
            />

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
