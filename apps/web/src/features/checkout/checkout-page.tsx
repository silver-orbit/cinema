import { CheckoutTickets } from './checkout-tickets';
import { serverTime } from '@/lib/server-time';
import { AlertCircle, Check, Copy, Loader2, Ticket } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  useCancelPendingOrder,
  useConfirmOrderPayment,
  useGetOrderCheckout,
  getGetOrderCheckoutQueryKey,
} from '@/api/generated/endpoints/orders/orders';
import { ErrorCode } from '@/api/generated/model';
import type { OrderPaymentResponseDataQr } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { loginPath } from '@/features/auth/return-to';
import { useSession } from '@/features/auth/session';
import { CheckoutActionsPanel } from './checkout-actions-panel';
import { CheckoutBillCard } from './checkout-bill-card';
import { CheckoutStatusBadge } from './checkout-status-badge';
import { CheckoutStatusNotice } from './checkout-status-notice';
import {
  buildTicketsPath,
  forgetPaymentOrder,
  isValidOrderId,
  parsePayosReturnHint,
  redirectToExternalCheckoutUrl,
  rememberPaymentOrder,
} from './checkout.navigation';
import {
  deriveCheckoutPhase,
  deriveTicketState,
  getActiveDeadline,
  getCheckoutHeading,
  getCrossedBoundaryMs,
} from './checkout.state';

const RECONCILE_POLL_INTERVAL_MS = 5_000;
const TICKET_POLL_INTERVAL_MS = 5_000;
const TICKET_POLL_MAX_ATTEMPTS = 12;

const CONFIRM_CONFLICT_CODES = new Set<string>([
  ErrorCode.ORDERPRICE_CHANGED,
  ErrorCode.ORDERVERSION_CONFLICT,
  ErrorCode.ORDERINVALID_STATUS,
  ErrorCode.ORDEREXPIRED,
  ErrorCode.ORDERPAYMENT_EXPIRED,
  ErrorCode.CONFLICT,
]);

const CONFIRM_RELOAD_CODES = new Set<string>([
  ...CONFIRM_CONFLICT_CODES,
  ErrorCode.ORDERNOT_FOUND,
  ErrorCode.ORDERSALES_CLOSED,
  ErrorCode.ORDERINVALID_SEAT,
  ErrorCode.ORDERCONCESSION_UNAVAILABLE,
  ErrorCode.ORDERINVALID_TOTAL,
  ErrorCode.SERVICE_UNAVAILABLE,
  ErrorCode.GATEWAY_TIMEOUT,
]);

const CANCEL_RELOAD_CODES = new Set<string>([
  ErrorCode.ORDERVERSION_CONFLICT,
  ErrorCode.ORDERINVALID_STATUS,
  ErrorCode.ORDEREXPIRED,
  ErrorCode.ORDERNOT_FOUND,
  ErrorCode.CONFLICT,
]);

/** Built while rendering, so the text follows the language on screen. */
type ActionError = { message: (t: TFunction<'booking'>) => string };

function CheckoutSkeleton() {
  const { t } = useTranslation('booking');
  return (
    <Container
      role="status"
      aria-busy="true"
      aria-label={t('Loading order checkout')}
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

function CheckoutPageContent({ orderId }: { orderId: string }) {
  const { t } = useTranslation('booking');
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [checkingLink, setCheckingLink] = useState(false);
  const validId = isValidOrderId(orderId);
  const payosHint = parsePayosReturnHint(location.search);

  const viewer = session.user?.id ?? session.status;
  const query = useGetOrderCheckout(orderId, {
    query: {
      queryKey: [...getGetOrderCheckoutQueryKey(orderId), viewer],
      gcTime: 0,
      enabled: validId && session.status !== 'loading',
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });

  const confirmMutation = useConfirmOrderPayment();
  const cancelMutation = useCancelPendingOrder();

  const [localNow, setLocalNow] = useState(() => Date.now());
  const nowMs = serverTime(query, localNow);
  const [paymentLink, setPaymentLink] = useState<{
    qr: NonNullable<OrderPaymentResponseDataQr>;
    checkoutUrl: string;
    expiresAt: string;
  } | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [staleVersionLocked, setStaleVersionLocked] = useState<number | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelRetryUntilMs, setCancelRetryUntilMs] = useState<number | null>(null);
  const [cancelUnconfirmed, setCancelUnconfirmed] = useState<ActionError | null>(null);
  const [paymentReceived, setPaymentReceived] = useState(false);
  const [copied, setCopied] = useState(false);

  const confirmInFlightRef = useRef(false);
  const cancelInFlightRef = useRef(false);
  const crossedBoundariesRef = useRef(new Set<string>());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFetchingRef = useRef(false);
  const ticketPollAttemptsRef = useRef(0);
  const [ticketPollSlow, setTicketPollSlow] = useState(false);

  const checkout = query.data?.data;
  const orderPhase = checkout ? deriveCheckoutPhase(checkout, nowMs) : null;
  // The gateway has the money before the order turns paid, so paying or cancelling again is off.
  const phase =
    paymentReceived && orderPhase === 'pending_payment_active'
      ? 'pending_payment_reconciling'
      : orderPhase;
  const ticketState = checkout ? deriveTicketState(checkout) : 'unknown';
  const ticketsPath = ticketState === 'ready' ? buildTicketsPath(orderId) : null;
  const activeDeadline = checkout && phase ? getActiveDeadline(checkout, phase) : null;
  const activeDeadlineTargetMs = activeDeadline?.targetMs ?? null;
  const isMutating = checkingLink || confirmMutation.isPending || cancelMutation.isPending;
  const isConfirmLocked =
    staleVersionLocked !== null &&
    checkout !== undefined &&
    checkout.version === staleVersionLocked;

  useEffect(() => {
    isFetchingRef.current = query.isFetching;
  }, [query.isFetching]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const cancelRetryRemainingSec =
    cancelRetryUntilMs !== null
      ? Math.max(0, Math.ceil((cancelRetryUntilMs - localNow) / 1000))
      : 0;

  // Tick every second while an active deadline or cancel retry cooldown runs.
  useEffect(() => {
    if (activeDeadlineTargetMs === null && cancelRetryRemainingSec <= 0) return;
    const interval = setInterval(() => {
      setLocalNow(Date.now());
    }, 1000);
    return () => clearInterval(interval);
  }, [activeDeadlineTargetMs, cancelRetryRemainingSec]);

  // Refetch once when crossing paymentExpiresAt or expiresAt live (never refetch immediately on mount).
  const refetchOrder = query.refetch;
  const evaluatedAt = serverTime(query, query.dataUpdatedAt);
  useEffect(() => {
    if (!checkout || evaluatedAt <= 0) return;
    const crossedMs = getCrossedBoundaryMs(checkout, nowMs);
    if (crossedMs === null || crossedMs <= evaluatedAt) return;
    const key = `${checkout.orderId}:${checkout.version}:${checkout.status}:${crossedMs}`;
    if (crossedBoundariesRef.current.has(key)) return;
    crossedBoundariesRef.current.add(key);
    void refetchOrder();
  }, [checkout, nowMs, evaluatedAt, refetchOrder]);

  // Revalidate with the server whenever the browser tab becomes visible or restores from bfcache.
  const checkoutStatus = checkout?.status;
  useEffect(() => {
    if (checkoutStatus !== 'pending' && checkoutStatus !== 'pending_payment') {
      return;
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setLocalNow(Date.now());
      void refetchOrder();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setLocalNow(Date.now());
      void refetchOrder();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [checkoutStatus, refetchOrder]);

  // Reloading after a scan loses the QR panel but must keep polling.
  const isFetching = query.isFetching;
  useEffect(() => {
    const shouldPoll =
      phase === 'pending_payment_reconciling' || phase === 'pending_payment_active';
    if (!shouldPoll) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || isFetching) return;
      setLocalNow(Date.now());
      void refetchOrder();
    }, RECONCILE_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [phase, isFetching, refetchOrder]);

  // Drop the remembered order once the server reports a terminal state for it.
  useEffect(() => {
    if (phase === 'paid' || phase === 'expired' || phase === 'cancelled') {
      forgetPaymentOrder(orderId);
    }
  }, [phase, orderId]);

  const isAwaitingPayment = phase === 'pending_payment_active';
  // An unconfirmed cancel only matters while the order still waits for payment.
  const shownError = actionError ?? (isAwaitingPayment ? cancelUnconfirmed : null);

  // The QR panel belongs to the live payment link only.
  const activePaymentLink = isAwaitingPayment ? paymentLink : null;

  // Poll for issued tickets after payment, capped so it cannot run forever.
  useEffect(() => {
    if (phase !== 'paid' || ticketState !== 'preparing' || ticketPollSlow) return;
    ticketPollAttemptsRef.current = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || isFetchingRef.current) return;
      if (ticketPollAttemptsRef.current >= TICKET_POLL_MAX_ATTEMPTS) {
        setTicketPollSlow(true);
        return;
      }
      ticketPollAttemptsRef.current += 1;
      void refetchOrder();
    }, TICKET_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [phase, ticketState, ticketPollSlow, refetchOrder]);

  const handleCheckTickets = () => {
    // One manual re-check per click; the slow state only clears on new data.
    void refetchOrder();
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard?.writeText(code);
      setCopied(true);
      toast.success(t('Booking code copied.'));
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('Could not copy booking code.'));
    }
  };

  const handleConfirmOrContinuePayment = async () => {
    if (!checkout || confirmInFlightRef.current || confirmMutation.isPending || isConfirmLocked) {
      return;
    }

    const startedAt = performance.now();
    const currentNow = serverTime(query);
    const currentPhase = deriveCheckoutPhase(checkout, currentNow);
    if (currentPhase !== 'pending' && currentPhase !== 'pending_payment_active') {
      setLocalNow(Date.now());
      void query.refetch();
      return;
    }
    if (currentPhase === 'pending' && checkout.totalAmount <= 0) {
      setActionError({
        message: (t) => t('Orders with a 0 ₫ total cannot proceed to online payment.'),
      });
      return;
    }

    setActionError(null);
    confirmInFlightRef.current = true;
    setCheckingLink(true);
    try {
      const response = await confirmMutation.mutateAsync({
        id: orderId,
        data: { version: checkout.version },
      });
      const refreshed = await query.refetch({ throwOnError: true });
      const latest = refreshed.data?.data;
      // A delayed GET must not make an older link appear usable again.
      const now = Math.max(serverTime(refreshed), currentNow + (performance.now() - startedAt));
      setLocalNow(Date.now());
      const { paymentExpiresAt, checkoutExpiresAt } = response.data;
      if (
        !latest ||
        latest.orderId !== orderId ||
        deriveCheckoutPhase(latest, now) !== 'pending_payment_active' ||
        !(Date.parse(paymentExpiresAt) > now) ||
        (checkoutExpiresAt !== undefined && !(Date.parse(checkoutExpiresAt) > now))
      ) {
        if (latest && deriveCheckoutPhase(latest, now) === 'pending_payment_active')
          setActionError({
            message: (t) =>
              t('This payment link has expired. Refresh your order to check its status.'),
          });
        return;
      }
      // Remembered so the PayOS return/cancel landing can find this order again.
      rememberPaymentOrder(orderId);
      if (response.data.qr) {
        setPaymentLink({
          qr: response.data.qr,
          checkoutUrl: response.data.checkoutUrl,
          expiresAt: new Date(
            Math.min(
              Date.parse(checkoutExpiresAt ?? paymentExpiresAt),
              Date.parse(paymentExpiresAt),
            ),
          ).toISOString(),
        });
        return;
      }
      const redirected = redirectToExternalCheckoutUrl(response.data.checkoutUrl);
      if (!redirected) {
        setActionError({
          message: (t) => t('Received an invalid payment link from the server. Please try again.'),
        });
      }
    } catch (error) {
      const message = getErrorMessage(error);
      setActionError({ message: () => getErrorMessage(error) });

      if (error instanceof ApiError) {
        const isConflict = CONFIRM_CONFLICT_CODES.has(error.code) || error.status === 409;
        if (isConflict) {
          toast.error(message);
        }
        if (
          error.code === ErrorCode.ORDERPRICE_CHANGED ||
          error.code === ErrorCode.ORDERVERSION_CONFLICT
        ) {
          setStaleVersionLocked(checkout.version);
        }
        const shouldReload =
          isConflict ||
          CONFIRM_RELOAD_CODES.has(error.code) ||
          error.code.startsWith('PAYMENT.') ||
          error.status === 404 ||
          error.status === 422 ||
          error.status === 503 ||
          error.status === 504;
        if (shouldReload) {
          void query.refetch();
        }
      }
    } finally {
      confirmInFlightRef.current = false;
      setCheckingLink(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!checkout || cancelInFlightRef.current || cancelMutation.isPending) return;
    cancelInFlightRef.current = true;
    setActionError(null);
    setCancelUnconfirmed(null);
    try {
      await cancelMutation.mutateAsync({
        id: orderId,
        params: { version: checkout.version },
      });
      await query.refetch();
      toast.success(t('Order cancelled. Your seats have been released.'));
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.ORDERALREADY_PAID) {
        setPaymentReceived(true);
        toast.info(getErrorMessage(error));
        // The order may turn paid a few seconds later; the tickets then open by themselves.
        void navigate(buildTicketsPath(orderId), { replace: true });
        await query.refetch();
        return;
      }

      if (error instanceof ApiError && error.code === ErrorCode.ORDERCANCEL_UNCONFIRMED) {
        const now = Date.now();
        const message = getErrorMessage(error);
        setLocalNow(now);
        setCancelRetryUntilMs(now + (error.retryAfterSeconds ?? 0) * 1000);
        setCancelUnconfirmed({ message: () => getErrorMessage(error) });
        toast.error(message);
        return;
      }

      const message = getErrorMessage(error);
      setActionError({ message: () => getErrorMessage(error) });
      toast.error(message);

      if (
        error instanceof ApiError &&
        (CANCEL_RELOAD_CODES.has(error.code) || error.status === 409 || error.status === 404)
      ) {
        // Reload the latest server state and let the dialog close so the updated bill is visible.
        void query.refetch();
        return;
      }
      throw error;
    } finally {
      cancelInFlightRef.current = false;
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
        <h1 className="text-3xl font-extrabold tracking-tight">{t('Order not found')}</h1>
        <p className="max-w-md text-sm leading-6 text-muted-foreground">
          {t(
            'This order does not exist, belongs to another session, or can no longer be opened from this browser.',
          )}
        </p>
        {session.status === 'unauthenticated' && (
          <p className="max-w-md text-xs text-muted-foreground">
            {t('Created this order while signed in? Sign in with that account to view your bill.')}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          <Button asChild>
            <Link to="/movies">{t('Browse movies')}</Link>
          </Button>
          {session.status === 'unauthenticated' && (
            <Button asChild variant="secondary">
              <Link to={loginPath(location.pathname + location.search)}>{t('Sign in')}</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to="/">{t('Back to home')}</Link>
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
          <AlertTitle>{t('Could not load your order')}</AlertTitle>
          <AlertDescription>{getErrorMessage(query.error)}</AlertDescription>
        </Alert>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button
            variant="secondary"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            {query.isFetching && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {t('Try again')}
          </Button>
          {isUnauthorized && (
            <Button asChild>
              <Link to={loginPath(location.pathname + location.search)}>{t('Sign in')}</Link>
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to="/movies">{t('Browse movies')}</Link>
          </Button>
        </div>
      </Container>
    );
  }

  const heading = getCheckoutHeading(phase);
  // i18n-dynamic: marked in checkout.state.ts
  const [title, subtitle] = [t(heading.title), t(heading.subtitle)];
  const remainingMs = activeDeadline ? Math.max(0, activeDeadline.targetMs - nowMs) : 0;

  return (
    <Container className={`${headerOffset} flex flex-col gap-6 pb-16`}>
      <header className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <CheckoutStatusBadge phase={phase} />
            <span className="text-xs text-muted-foreground">
              {t('Order v{{version}}', { version: checkout.version })}
            </span>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 rounded-xl border border-white/10 bg-surface px-4 py-3 sm:justify-start">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              {t('Booking code')}
            </p>
            <p className="font-mono text-lg font-extrabold tracking-wider text-foreground">
              {checkout.bookingCode}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t('Copy booking code')}
            onClick={() => void handleCopyCode(checkout.bookingCode)}
          >
            {copied ? (
              <Check className="size-3.5 text-success" aria-hidden="true" />
            ) : (
              <Copy className="size-3.5" aria-hidden="true" />
            )}
            {copied ? t('Copied') : t('Copy')}
          </Button>
        </div>
      </header>

      <CheckoutStatusNotice
        phase={phase}
        checkout={checkout}
        payosHint={payosHint}
        ticketState={ticketState}
        ticketPollSlow={ticketPollSlow}
        ticketsPath={ticketsPath}
        onCheckTickets={handleCheckTickets}
        isFetching={query.isFetching}
      />

      {phase === 'paid' && ticketsPath && location.hash === '#tickets' && !query.isError && (
        <CheckoutTickets viewer={viewer} orderId={orderId} />
      )}
      {query.isRefetchError && (
        <Alert variant="warning">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>{t('Could not refresh order status')}</AlertTitle>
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
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {shownError && (
        <Alert variant="error">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>{t('Action could not be completed')}</AlertTitle>
          <AlertDescription>{shownError.message(t)}</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <CheckoutBillCard checkout={checkout} />

        <CheckoutActionsPanel
          checkout={checkout}
          phase={phase}
          ticketsPath={ticketsPath}
          activeDeadline={activeDeadline}
          remainingMs={remainingMs}
          isConfirming={checkingLink || confirmMutation.isPending}
          isCancelling={cancelMutation.isPending}
          cancelRetryRemainingSec={cancelRetryRemainingSec}
          isMutating={isMutating}
          isFetching={query.isFetching}
          confirmLocked={isConfirmLocked}
          paymentLink={activePaymentLink}
          paymentLinkRemainingMs={
            activePaymentLink ? Date.parse(activePaymentLink.expiresAt) - nowMs : 0
          }
          onConfirmOrContinue={() => void handleConfirmOrContinuePayment()}
          onRequestCancel={() => setCancelOpen(true)}
          onRefreshStatus={() => {
            setActionError(null);
            setCancelUnconfirmed(null);
            setLocalNow(Date.now());
            void query.refetch();
          }}
        />
      </div>

      <ConfirmDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={t('Cancel this order?')}
        description={
          checkout.status === 'pending_payment'
            ? t(
                'Cancelling closes your payment link and releases your reserved seats. If payment was already received, your order will stay confirmed and your tickets will appear instead.',
              )
            : t(
                'Cancelling immediately releases your reserved seats so other customers can book them. This cannot be undone.',
              )
        }
        confirmLabel={t('Cancel order')}
        pendingLabel={t('Cancelling…')}
        cancelLabel={t('Keep order')}
        variant="destructive"
        onConfirm={handleCancelOrder}
      />
    </Container>
  );
}

export function CheckoutPage() {
  const { orderId = '' } = useParams();
  const session = useSession();
  return (
    <CheckoutPageContent
      key={orderId + ':' + (session.user?.id ?? session.status)}
      orderId={orderId}
    />
  );
}
