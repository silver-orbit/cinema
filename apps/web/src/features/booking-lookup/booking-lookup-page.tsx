import type { BookingLookup } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon, RotateCwIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { parsePageParam } from '@/features/bookings';
import { useCountdown } from '@/hooks/use-countdown';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import {
  clearBookingLookupCache,
  endGuestBookingLookup,
  useGuestBookingLookupResults,
} from './booking-lookup.api';
import { BookingLookupRequestStep } from './booking-lookup-request-step';
import { BookingLookupResultsView } from './booking-lookup-results-view';
import {
  isLookupSessionExpiredError,
  LOOKUP_OTP_COOLDOWN_SECONDS,
  LOOKUP_RESULTS_PAGE_SIZE,
} from './booking-lookup.schema';
import { BookingLookupVerifyStep } from './booking-lookup-verify-step';

type LookupMode = 'probing' | 'request' | 'verify' | 'results';

type LookupLocationState = {
  startOver?: boolean;
  sessionExpired?: boolean;
} | null;

const SESSION_EXPIRED_MESSAGE = tKey(
  'Your 10-minute verification session has expired. Verify your email again to view your guest bookings.',
  'account',
);

export function BookingLookupPage() {
  const { t } = useTranslation(['account', 'common']);
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePageParam(searchParams.get('page'));

  const initialState = location.state as LookupLocationState;

  // Lookup email, optional booking code, and verification state live in React memory only
  // (never persisted in URL query params, localStorage, or console logs).
  const [mode, setMode] = useState<LookupMode>(() =>
    initialState?.startOver || initialState?.sessionExpired ? 'request' : 'probing',
  );
  const [pendingLookup, setPendingLookup] = useState<BookingLookup | null>(null);
  const [prefillEmail, setPrefillEmail] = useState('');
  const [lastSentAt, setLastSentAt] = useState<number | undefined>(undefined);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState<string | null>(() =>
    initialState?.sessionExpired ? SESSION_EXPIRED_MESSAGE : null,
  );

  // The notice belongs to this visit only: coming Back or reloading must check the session again.
  useEffect(() => {
    if (location.state) {
      navigate({ pathname: location.pathname, search: location.search }, { replace: true });
    }
  }, [location, navigate]);

  const modeRef = useRef<LookupMode>(mode);
  const autoOpenPendingRef = useRef(false);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const { remaining, isRunning, start: startCountdown, reset: resetCountdown } = useCountdown();

  const clearCachedOrders = useCallback(() => {
    clearBookingLookupCache(queryClient);
  }, [queryClient]);

  const handleStartOver = useCallback(
    (options?: { keepEmailOnly?: boolean; expired?: boolean; sessionGone?: boolean }) => {
      if (!options?.sessionGone) endGuestBookingLookup();
      resetCountdown();
      autoOpenPendingRef.current = false;
      setSessionExpiresAt(null);
      setLastSentAt(undefined);
      setPrefillEmail(options?.keepEmailOnly ? (pendingLookup?.email ?? '') : '');
      setPendingLookup(null);
      setSessionExpiredNotice(options?.expired ? SESSION_EXPIRED_MESSAGE : null);
      setMode('request');
      if (searchParams.has('page')) {
        setSearchParams({}, { replace: true });
      }
    },
    [pendingLookup?.email, resetCountdown, searchParams, setSearchParams],
  );

  // Whenever lookup is back on step 1 (queries disabled), wipe any cached orders/QR immediately.
  useEffect(() => {
    if (mode === 'request') {
      clearCachedOrders();
    }
  }, [mode, clearCachedOrders]);

  const shouldQueryResults = mode === 'probing' || mode === 'results';
  const resultsQuery = useGuestBookingLookupResults(
    { page, limit: LOOKUP_RESULTS_PAGE_SIZE },
    {
      enabled: shouldQueryResults,
      onSuccess: () => {
        if (modeRef.current === 'probing') {
          setMode('results');
        }
      },
      onUnauthorized: () => {
        const wasViewingResults = modeRef.current === 'results';
        handleStartOver({ expired: wasViewingResults, sessionGone: true });
      },
    },
  );

  // When an optional bookingCode filter matched a single booking right after OTP verify, open it directly.
  useEffect(() => {
    if (mode !== 'results' || !autoOpenPendingRef.current) return;
    if (!resultsQuery.isSuccess || page !== 1) return;

    autoOpenPendingRef.current = false;
    const items = resultsQuery.data.data;
    if (items.length === 1) {
      navigate(`/tickets/${encodeURIComponent(items[0].orderId)}`, {
        state: { fromPage: 1 },
      });
    }
  }, [mode, resultsQuery.isSuccess, resultsQuery.data, page, navigate]);

  const handleCodeRequested = (payload: BookingLookup) => {
    // Always wipe any previously cached lookup orders/QR before starting a new verification.
    clearCachedOrders();
    autoOpenPendingRef.current = false;
    setSessionExpiredNotice(null);
    setSessionExpiresAt(null);
    setPendingLookup(payload);
    setPrefillEmail('');
    setLastSentAt(Date.now());
    startCountdown(LOOKUP_OTP_COOLDOWN_SECONDS);
    setMode('verify');
  };

  const handleVerified = ({ expiresAt }: { expiresAt: string | null }) => {
    clearCachedOrders();
    resetCountdown();
    setSessionExpiredNotice(null);
    setSessionExpiresAt(expiresAt);
    autoOpenPendingRef.current = Boolean(pendingLookup?.bookingCode);
    if (page !== 1) {
      setSearchParams({}, { replace: true });
    }
    setMode('results');
  };

  const handlePageChange = (nextPage: number) => {
    autoOpenPendingRef.current = false;
    setSearchParams(nextPage > 1 ? { page: String(nextPage) } : {});
  };

  const isSessionExpired =
    shouldQueryResults && resultsQuery.isError && isLookupSessionExpiredError(resultsQuery.error);

  if (mode === 'probing') {
    if (resultsQuery.isError && !isSessionExpired) {
      return (
        <Container
          className={cn(
            headerOffset,
            'flex min-h-[calc(100dvh-120px)] items-center justify-center pb-12',
          )}
        >
          <div className="w-full max-w-[520px] space-y-5 rounded-2xl border border-border bg-card p-6 shadow-2xl sm:p-8">
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertTitle>{t('Connection problem')}</AlertTitle>
              <AlertDescription className="text-error">
                {getErrorMessage(resultsQuery.error)}
              </AlertDescription>
            </Alert>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={resultsQuery.isFetching}
                aria-busy={resultsQuery.isFetching || undefined}
                onClick={() => void resultsQuery.refetch()}
              >
                {resultsQuery.isFetching ? (
                  <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCwIcon className="size-4" aria-hidden="true" />
                )}
                {t('Try again')}
              </Button>
              <Button type="button" onClick={() => handleStartOver()}>
                {t('Start a new lookup')}
              </Button>
            </div>
          </div>
        </Container>
      );
    }

    return (
      <Container
        className={cn(
          headerOffset,
          'flex min-h-[calc(100dvh-120px)] items-center justify-center pb-12',
        )}
      >
        <div
          aria-label={t('Checking lookup session')}
          aria-busy="true"
          className="w-full max-w-[520px] space-y-4 rounded-2xl border border-border bg-card p-6 shadow-2xl sm:p-8"
        >
          <Skeleton className="h-5 w-32 rounded-full" />
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      </Container>
    );
  }

  if (mode === 'results' && !isSessionExpired) {
    const nonAuthError = resultsQuery.isError && !resultsQuery.data ? resultsQuery.error : null;

    return (
      <Container className={cn(headerOffset, 'pb-12 lg:pb-16')}>
        <div className="mx-auto max-w-4xl">
          <BookingLookupResultsView
            bookings={resultsQuery.data?.data ?? []}
            meta={resultsQuery.data?.meta}
            page={page}
            isLoading={resultsQuery.isPending}
            isFetching={resultsQuery.isFetching}
            error={nonAuthError}
            sessionExpiresAt={sessionExpiresAt}
            activeBookingCodeFilter={pendingLookup?.bookingCode}
            onRetry={() => void resultsQuery.refetch()}
            onPageChange={handlePageChange}
            onStartOver={handleStartOver}
          />
        </div>
      </Container>
    );
  }

  return (
    <Container
      className={cn(
        headerOffset,
        'flex min-h-[calc(100dvh-120px)] items-center justify-center pb-12',
      )}
    >
      <div className="w-full max-w-[520px] rounded-2xl border border-border bg-card p-6 shadow-2xl sm:p-8">
        {mode === 'verify' && pendingLookup ? (
          <BookingLookupVerifyStep
            lookupRequest={pendingLookup}
            lastSentAt={lastSentAt}
            remaining={remaining}
            isRunning={isRunning}
            onStartCountdown={startCountdown}
            onCodeResent={setLastSentAt}
            onVerified={handleVerified}
            onStartOver={() => handleStartOver()}
          />
        ) : (
          <BookingLookupRequestStep
            key={`${prefillEmail || 'fresh'}-${sessionExpiredNotice ? 'expired' : 'active'}`}
            initialEmail={prefillEmail}
            sessionExpiredNotice={sessionExpiredNotice ? t(sessionExpiredNotice) : null}
            onCodeRequested={handleCodeRequested}
          />
        )}
      </div>
    </Container>
  );
}
