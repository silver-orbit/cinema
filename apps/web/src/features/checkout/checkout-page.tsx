import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Info,
  Loader2,
  Pencil,
  RefreshCw,
  Ticket,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { ErrorCode, type CheckoutResponseData } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { loginPath } from '@/features/auth/return-to';
import { useSession } from '@/features/auth/session';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { CheckoutBillCard } from './checkout-bill-card';
import { CheckoutStatusBadge } from './checkout-status-badge';
import {
  getGetOrderCheckoutQueryKey,
  isEndpointUnavailableError,
  useCancelPendingOrder,
  useConfirmOrderPayment,
  useGetOrderCheckout,
} from './checkout.api';
import {
  buildEditOrderPath,
  buildReselectSeatsPath,
  isValidOrderId,
  parsePayosReturnHint,
  redirectToExternalCheckoutUrl,
  type PayosReturnHint,
} from './checkout.navigation';
import {
  deriveCheckoutPhase,
  formatRemainingDuration,
  getActiveDeadline,
  getCrossedBoundaryMs,
  type CheckoutPhase,
} from './checkout.state';

const RECONCILE_POLL_INTERVAL_MS = 5_000;

function CheckoutSkeleton() {
  return (
    <Container
      role="status"
      aria-busy="true"
      aria-label="Loading order checkout"
      className={`${headerOffset} flex flex-col gap-6 pb-16`}
    >
      <div className="flex flex-col gap-3">
        <Skeleton className="h-6 w-32 rounded-full" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-44 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    </Container>
  );
}

function pageHeading(phase: CheckoutPhase): { title: string; subtitle: string } {
  switch (phase) {
    case 'pending':
      return {
        title: 'Review your bill',
        subtitle: 'Check your seats, concessions, and total before continuing to PayOS.',
      };
    case 'pending_payment_active':
      return {
        title: 'Complete your payment',
        subtitle:
          'Your order is locked for payment. Continue to PayOS before the payment link expires.',
      };
    case 'pending_payment_reconciling':
      return {
        title: 'Verifying your payment',
        subtitle: 'The payment link has expired while we check for a completed PayOS transaction.',
      };
    case 'paid':
      return {
        title: 'Payment confirmed',
        subtitle: 'Your booking is confirmed. Keep your booking code ready for cinema check-in.',
      };
    case 'expired':
      return {
        title: 'Order expired',
        subtitle: 'This reservation has expired and your held seats have been released.',
      };
    case 'cancelled':
      return {
        title: 'Order cancelled',
        subtitle: 'This order was cancelled and your reserved seats have been released.',
      };
  }
}

function StatusNotice({
  phase,
  checkout,
  payosHint,
}: {
  phase: CheckoutPhase;
  checkout: CheckoutResponseData;
  payosHint: PayosReturnHint | null;
}) {
  if (phase === 'paid') {
    return (
      <Alert variant="info" className="border-success/35 bg-success/10 text-success">
        <CheckCircle2 aria-hidden="true" />
        <AlertTitle>Booking confirmed</AlertTitle>
        <AlertDescription className="text-soft-foreground">
          <p>
            Payment has been verified by our server. Show booking code{' '}
            <strong className="font-mono text-foreground">{checkout.bookingCode}</strong> at the
            cinema counter to collect your tickets and concessions.
          </p>
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'expired') {
    return (
      <Alert variant="warning">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>This order has expired</AlertTitle>
        <AlertDescription>
          The reservation window ended on {formatDate(checkout.expiresAt)} at{' '}
          {formatTime(checkout.expiresAt)}. Actions are locked and no replacement order was created
          automatically. Select seats again to start a new booking.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'cancelled') {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>This order was cancelled</AlertTitle>
        <AlertDescription>
          Your seats were released back to the screening. You can choose seats again whenever you
          are ready.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_reconciling') {
    return (
      <Alert variant="warning">
        <RefreshCw className="animate-spin" aria-hidden="true" />
        <AlertTitle>Payment link expired — verifying status</AlertTitle>
        <AlertDescription>
          {payosHint === 'return'
            ? 'We received your return from PayOS and are still waiting for server verification. '
            : 'The PayOS payment link has expired. '}
          We are reconciling any payment already submitted until {formatTime(checkout.expiresAt)}.
          Do not start a new payment while verification is in progress.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_active' && payosHint === 'return') {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>Returned from PayOS — awaiting server confirmation</AlertTitle>
        <AlertDescription>
          Your payment has not been confirmed by our server yet. Wait a moment or click Refresh
          status to check again, or continue to PayOS if you have not finished paying.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_active' && payosHint === 'cancel') {
    return (
      <Alert variant="warning">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>Payment was not completed on PayOS</AlertTitle>
        <AlertDescription>
          Your order is still locked while awaiting payment. You can continue to PayOS before the
          payment link expires, or refresh to check the latest server status.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending' && payosHint !== null) {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>Server status loaded</AlertTitle>
        <AlertDescription>
          This order has not been paid yet. Review your bill and confirm when ready to continue to
          PayOS.
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}

function CheckoutPageContent({ orderId }: { orderId: string }) {
  const session = useSession();
  const location = useLocation();
  const queryClient = useQueryClient();
  const validId = isValidOrderId(orderId);
  const payosHint = parsePayosReturnHint(location.search);

  const query = useGetOrderCheckout(orderId, {
    query: {
      enabled: validId && session.status !== 'loading',
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });

  const confirmMutation = useConfirmOrderPayment(orderId);
  const cancelMutation = useCancelPendingOrder(orderId);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const confirmInFlightRef = useRef(false);
  const crossedBoundariesRef = useRef(new Set<string>());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const checkout = query.data?.data;
  const phase = checkout ? deriveCheckoutPhase(checkout, nowMs) : null;
  const activeDeadline = checkout && phase ? getActiveDeadline(checkout, phase) : null;
  const activeDeadlineTargetMs = activeDeadline?.targetMs ?? null;
  const isMutating = confirmMutation.isPending || cancelMutation.isPending;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Tick every second only while an active deadline (hold, payment link, or reconciliation) runs.
  useEffect(() => {
    if (activeDeadlineTargetMs === null) return;
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [activeDeadlineTargetMs]);

  // Refetch once when crossing paymentExpiresAt or expiresAt live (never refetch immediately on mount).
  const refetchOrder = query.refetch;
  const dataUpdatedAt = query.dataUpdatedAt;
  useEffect(() => {
    if (!checkout || dataUpdatedAt <= 0) return;
    const crossedMs = getCrossedBoundaryMs(checkout, nowMs);
    if (crossedMs === null || crossedMs <= dataUpdatedAt) return;
    const key = `${checkout.orderId}:${checkout.version}:${checkout.status}:${crossedMs}`;
    if (crossedBoundariesRef.current.has(key)) return;
    crossedBoundariesRef.current.add(key);
    void refetchOrder();
  }, [checkout, nowMs, dataUpdatedAt, refetchOrder]);

  // Revalidate with the server whenever the browser tab becomes visible or restores from bfcache.
  const checkoutStatus = checkout?.status;
  useEffect(() => {
    if (checkoutStatus !== 'pending' && checkoutStatus !== 'pending_payment') {
      return;
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setNowMs(Date.now());
      void refetchOrder();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setNowMs(Date.now());
      void refetchOrder();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [checkoutStatus, refetchOrder]);

  // Gently poll server status while reconciling or right after returning from PayOS.
  const isFetching = query.isFetching;
  useEffect(() => {
    const shouldPoll =
      phase === 'pending_payment_reconciling' ||
      (phase === 'pending_payment_active' && payosHint === 'return');
    if (!shouldPoll) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || isFetching) return;
      setNowMs(Date.now());
      void refetchOrder();
    }, RECONCILE_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [phase, payosHint, isFetching, refetchOrder]);

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      toast.success('Booking code copied.');
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy booking code.');
    }
  };

  const handleConfirmOrContinuePayment = async () => {
    if (!checkout || confirmInFlightRef.current || confirmMutation.isPending) return;

    const currentNow = Date.now();
    const currentPhase = deriveCheckoutPhase(checkout, currentNow);
    if (currentPhase !== 'pending' && currentPhase !== 'pending_payment_active') {
      setNowMs(currentNow);
      void query.refetch();
      return;
    }
    if (currentPhase === 'pending' && checkout.totalAmount <= 0) {
      setActionError('Orders with a 0 ₫ total cannot proceed to online payment.');
      return;
    }

    setActionError(null);
    confirmInFlightRef.current = true;
    try {
      const result = await confirmMutation.mutateAsync({ version: checkout.version });
      await queryClient.invalidateQueries({ queryKey: getGetOrderCheckoutQueryKey(orderId) });
      const redirected = redirectToExternalCheckoutUrl(result.checkoutUrl);
      if (!redirected) {
        setActionError('Received an invalid payment link from the server. Please try again.');
      }
    } catch (error) {
      if (isEndpointUnavailableError(error)) {
        setActionError(
          'Online payment confirmation is not enabled on this server yet. Please try again once payment checkout is available.',
        );
      } else if (error instanceof ApiError && error.status === 409) {
        const message =
          error.code === 'CONFLICT'
            ? 'Your order or pricing changed before payment started. We reloaded your latest bill—please review and try again.'
            : getErrorMessage(error);
        setActionError(message);
        toast.error(message);
        void query.refetch();
      } else if (
        error instanceof ApiError &&
        (error.status === 404 || error.status === 422 || error.code === ErrorCode.ORDERNOT_FOUND)
      ) {
        setActionError(getErrorMessage(error));
        void query.refetch();
      } else {
        setActionError(getErrorMessage(error));
      }
    } finally {
      confirmInFlightRef.current = false;
    }
  };

  const handleCancelOrder = async () => {
    if (!checkout || cancelMutation.isPending) return;
    setActionError(null);
    try {
      await cancelMutation.mutateAsync();
      await query.refetch();
      toast.success('Order cancelled. Your seats have been released.');
    } catch (error) {
      if (isEndpointUnavailableError(error)) {
        const message = 'Order cancellation is not enabled on this server yet.';
        setActionError(message);
        toast.error(message);
      } else if (error instanceof ApiError && (error.status === 409 || error.status === 404)) {
        const message =
          error.status === 409 && error.code === 'CONFLICT'
            ? 'This order can no longer be cancelled because its status changed. Reloading your bill.'
            : getErrorMessage(error);
        setActionError(message);
        toast.error(message);
        void query.refetch();
      } else {
        const message = getErrorMessage(error);
        setActionError(message);
        toast.error(message);
      }
      throw error;
    }
  };

  if (validId && (session.status === 'loading' || query.isPending)) {
    return <CheckoutSkeleton />;
  }

  const isNotFound =
    !validId ||
    (query.isError &&
      query.error instanceof ApiError &&
      (query.error.status === 404 ||
        query.error.status === 400 ||
        query.error.code === ErrorCode.ORDERNOT_FOUND));

  if (isNotFound) {
    return (
      <Container
        className={`${headerOffset} flex flex-col items-center gap-4 py-20 text-center sm:py-24`}
      >
        <div className="flex size-14 items-center justify-center rounded-2xl border border-white/10 bg-surface text-primary">
          <Ticket className="size-7" aria-hidden="true" />
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight">Order not found</h1>
        <p className="max-w-md text-sm leading-6 text-muted-foreground">
          This order does not exist, belongs to another session, or can no longer be opened from
          this browser.
        </p>
        {session.status === 'unauthenticated' && (
          <p className="max-w-md text-xs text-muted-foreground">
            Created this order while signed in? Sign in with that account to view your bill.
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          <Button asChild>
            <Link to="/movies">Browse movies</Link>
          </Button>
          {session.status === 'unauthenticated' && (
            <Button asChild variant="secondary">
              <Link to={loginPath(location.pathname + location.search)}>Sign in</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to="/">Back to home</Link>
          </Button>
        </div>
      </Container>
    );
  }

  if (!checkout || !phase) {
    const isUnauthorized = query.error instanceof ApiError && query.error.status === 401;
    return (
      <Container className={`${headerOffset} flex flex-col items-center gap-4 py-20 sm:py-24`}>
        <Alert variant="error" className="max-w-lg">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not load your order</AlertTitle>
          <AlertDescription>{getErrorMessage(query.error)}</AlertDescription>
        </Alert>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            variant="secondary"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            {query.isFetching && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Try again
          </Button>
          {isUnauthorized && (
            <Button asChild>
              <Link to={loginPath(location.pathname + location.search)}>Sign in</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to="/movies">Browse movies</Link>
          </Button>
        </div>
      </Container>
    );
  }

  const heading = pageHeading(phase);
  const remainingMs = activeDeadline ? Math.max(0, activeDeadline.targetMs - nowMs) : 0;
  const zeroTotalBlocked = phase === 'pending' && checkout.totalAmount <= 0;

  return (
    <Container className={`${headerOffset} flex flex-col gap-6 pb-16`}>
      <header className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <CheckoutStatusBadge phase={phase} />
            <span className="text-xs text-muted-foreground">Order v{checkout.version}</span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{heading.title}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{heading.subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 rounded-xl border border-white/10 bg-surface px-4 py-3 sm:justify-start">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              Booking code
            </p>
            <p className="font-mono text-lg font-extrabold tracking-wider text-foreground">
              {checkout.bookingCode}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Copy booking code"
            onClick={() => void handleCopyCode(checkout.bookingCode)}
          >
            {copied ? (
              <Check className="size-3.5 text-success" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      </header>

      <StatusNotice phase={phase} checkout={checkout} payosHint={payosHint} />

      {query.isRefetchError && (
        <Alert variant="warning">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not refresh order status</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-3">
            <span>{getErrorMessage(query.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              {query.isFetching && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {actionError && (
        <Alert variant="error">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Action could not be completed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <CheckoutBillCard checkout={checkout} />

        <aside
          aria-labelledby="checkout-actions-heading"
          className="flex flex-col gap-5 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6 lg:sticky lg:top-24"
        >
          <h2 id="checkout-actions-heading" className="text-base font-bold text-foreground">
            Payment &amp; actions
          </h2>

          {activeDeadline ? (
            <div
              role="timer"
              aria-label={`${activeDeadline.label} ${formatRemainingDuration(remainingMs)}`}
              className="rounded-xl border border-primary/25 bg-panel/80 p-4"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="size-3.5 text-primary" aria-hidden="true" />
                  {activeDeadline.label}
                </span>
                <span className="tabular-nums">Until {formatTime(activeDeadline.targetIso)}</span>
              </div>
              <p className="mt-2 font-mono text-3xl font-extrabold tracking-tight text-primary tabular-nums">
                {formatRemainingDuration(remainingMs)}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-panel/60 p-4 text-sm text-muted-foreground">
              {phase === 'paid' && (
                <p className="font-medium text-success">
                  Payment complete — seats and concessions are confirmed.
                </p>
              )}
              {phase === 'expired' && (
                <p>
                  Reservation expired at {formatDate(checkout.expiresAt)}{' '}
                  {formatTime(checkout.expiresAt)}.
                </p>
              )}
              {phase === 'cancelled' && <p>Reservation cancelled — seats have been released.</p>}
            </div>
          )}

          <div className="flex items-baseline justify-between gap-2 border-y border-white/10 py-4">
            <span className="text-sm text-muted-foreground">Total ({checkout.currency})</span>
            <span className="text-xl font-extrabold text-foreground tabular-nums">
              {formatCurrency(checkout.totalAmount)}
            </span>
          </div>

          {phase === 'pending' && (
            <div className="flex flex-col gap-3">
              <Button
                type="button"
                size="lg"
                className="w-full"
                disabled={isMutating || zeroTotalBlocked}
                aria-busy={confirmMutation.isPending || undefined}
                onClick={() => void handleConfirmOrContinuePayment()}
              >
                {confirmMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CreditCard className="size-4" aria-hidden="true" />
                )}
                {confirmMutation.isPending ? 'Opening PayOS…' : 'Confirm & pay with PayOS'}
              </Button>

              {zeroTotalBlocked && (
                <p className="text-xs text-warning">
                  Orders with a 0 ₫ total cannot proceed to online payment yet.
                </p>
              )}

              {isMutating ? (
                <Button type="button" variant="secondary" className="w-full" disabled>
                  <Pencil className="size-4" aria-hidden="true" />
                  Edit selection
                </Button>
              ) : (
                <Button asChild variant="secondary" className="w-full">
                  <Link
                    to={buildEditOrderPath(checkout)}
                    state={{ orderId: checkout.orderId, version: checkout.version }}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                    Edit selection
                  </Link>
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                className="w-full border-error/30 text-error hover:bg-destructive/15"
                disabled={isMutating}
                onClick={() => setCancelOpen(true)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Cancel order
              </Button>

              <p className="text-xs leading-5 text-muted-foreground">
                Confirming locks your seats and concessions and opens a PayOS checkout link for up
                to 5 minutes.
              </p>
            </div>
          )}

          {phase === 'pending_payment_active' && (
            <div className="flex flex-col gap-3">
              <Button
                type="button"
                size="lg"
                className="w-full"
                disabled={isMutating}
                aria-busy={confirmMutation.isPending || undefined}
                onClick={() => void handleConfirmOrContinuePayment()}
              >
                {confirmMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ExternalLink className="size-4" aria-hidden="true" />
                )}
                {confirmMutation.isPending ? 'Opening PayOS…' : 'Continue to PayOS'}
              </Button>

              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={query.isFetching || isMutating}
                onClick={() => {
                  setActionError(null);
                  setNowMs(Date.now());
                  void query.refetch();
                }}
              >
                <RefreshCw
                  className={query.isFetching ? 'size-4 animate-spin' : 'size-4'}
                  aria-hidden="true"
                />
                Refresh status
              </Button>

              <p className="text-xs leading-5 text-muted-foreground">
                Seats and concessions are locked while payment is in progress. Continuing reuses
                your existing PayOS link without extending the deadline.
              </p>
            </div>
          )}

          {phase === 'pending_payment_reconciling' && (
            <div className="flex flex-col gap-3">
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                disabled={query.isFetching}
                onClick={() => {
                  setActionError(null);
                  setNowMs(Date.now());
                  void query.refetch();
                }}
              >
                <RefreshCw
                  className={query.isFetching ? 'size-4 animate-spin' : 'size-4'}
                  aria-hidden="true"
                />
                Check status now
              </Button>

              <p className="text-xs leading-5 text-muted-foreground">
                The payment link has closed. We are checking for a completed PayOS payment until{' '}
                {formatTime(checkout.expiresAt)} and will not create a new payment link.
              </p>
            </div>
          )}

          {phase === 'paid' && (
            <div className="flex flex-col gap-3">
              <Button asChild className="w-full">
                <Link to="/movies">Browse movies</Link>
              </Button>
              <Button asChild variant="outline" className="w-full">
                <Link to="/">Back to home</Link>
              </Button>
            </div>
          )}

          {(phase === 'expired' || phase === 'cancelled') && (
            <div className="flex flex-col gap-3">
              <Button asChild size="lg" className="w-full">
                <Link to={buildReselectSeatsPath(checkout.screening.showtimeId)}>
                  Choose seats again
                </Link>
              </Button>
              <Button asChild variant="outline" className="w-full">
                <Link to="/movies">Browse movies</Link>
              </Button>
            </div>
          )}
        </aside>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this order?"
        description="Cancelling immediately releases your reserved seats so other customers can book them. This cannot be undone."
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        variant="destructive"
        onConfirm={handleCancelOrder}
      />
    </Container>
  );
}

export function CheckoutPage() {
  const { orderId = '' } = useParams();
  return <CheckoutPageContent key={orderId} orderId={orderId} />;
}
