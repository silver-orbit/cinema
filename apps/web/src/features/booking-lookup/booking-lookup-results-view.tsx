import type { BookingSummary } from '@repo/contracts';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  OctagonXIcon,
  RotateCwIcon,
  ShieldCheckIcon,
  TicketIcon,
} from 'lucide-react';
import { getErrorMessage } from '@/api/errors';
import type { PaginationMeta } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatTime } from '@/lib/format';
import { BookingSummaryCard } from '@/features/bookings';
import { LOOKUP_SESSION_MINUTES } from './booking-lookup.schema';

type BookingLookupResultsViewProps = {
  bookings: BookingSummary[];
  meta: PaginationMeta | undefined;
  page: number;
  isLoading: boolean;
  isFetching: boolean;
  error: unknown;
  sessionExpiresAt: string | null;
  activeBookingCodeFilter?: string;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
  onStartOver: (options?: { keepEmailOnly?: boolean }) => void;
};

function ResultsSkeleton() {
  return (
    <div aria-label="Loading guest bookings" aria-busy="true" className="space-y-4">
      {Array.from({ length: 3 }, (_, index) => (
        <div
          key={index}
          className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <Skeleton className="h-6 w-52" />
              <Skeleton className="h-4 w-32" />
            </div>
            <Skeleton className="h-6 w-20 rounded-md" />
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-28" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function BookingLookupResultsView({
  bookings,
  meta,
  page,
  isLoading,
  isFetching,
  error,
  sessionExpiresAt,
  activeBookingCodeFilter,
  onRetry,
  onPageChange,
  onStartOver,
}: BookingLookupResultsViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-3 py-1 text-xs font-semibold text-success">
            <ShieldCheckIcon className="size-3.5" aria-hidden="true" />
            {sessionExpiresAt
              ? `Verified session · active until ${formatTime(sessionExpiresAt)}`
              : `Verified guest session (${LOOKUP_SESSION_MINUTES} min)`}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            Your guest bookings
          </h1>
          <p className="text-sm text-muted-foreground">
            {activeBookingCodeFilter
              ? `Filtered by booking code ${activeBookingCodeFilter}. Open a booking to view tickets and QR codes.`
              : 'Showing guest bookings linked to your verified email, newest first. Open a booking to view tickets and QR codes.'}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onStartOver()}
          className="self-start sm:self-auto"
        >
          Change email / Start over
        </Button>
      </div>

      {isLoading ? (
        <ResultsSkeleton />
      ) : error ? (
        <section
          aria-label="Booking results error"
          className="space-y-4 rounded-2xl border border-white/10 bg-surface p-6 sm:p-8"
        >
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertTitle>Could not load your guest bookings</AlertTitle>
            <AlertDescription className="text-error">{getErrorMessage(error)}</AlertDescription>
          </Alert>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isFetching}
              aria-busy={isFetching || undefined}
              onClick={onRetry}
            >
              {isFetching ? (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCwIcon className="size-4" aria-hidden="true" />
              )}
              Try again
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => onStartOver()}>
              Start over
            </Button>
          </div>
        </section>
      ) : bookings.length === 0 ? (
        <section
          aria-label="No guest bookings found"
          className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-white/10 bg-surface px-6 py-12 text-center"
        >
          <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
            <TicketIcon className="size-6" aria-hidden="true" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h2 className="text-lg font-bold text-foreground">
              {activeBookingCodeFilter
                ? 'No guest booking matched that booking code'
                : page > 1
                  ? 'No bookings on this page'
                  : 'No guest bookings found'}
            </h2>
            <p className="text-sm text-muted-foreground">
              {activeBookingCodeFilter
                ? `We could not find a guest booking with code ${activeBookingCodeFilter} for this verified email. Check the code or look up all bookings without a code.`
                : page > 1
                  ? 'There are no guest bookings on this page.'
                  : 'There are no guest checkout bookings linked to this verified email. Bookings placed while signed in to a customer account do not appear here.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {activeBookingCodeFilter && (
              <Button
                type="button"
                variant="default"
                onClick={() => onStartOver({ keepEmailOnly: true })}
              >
                Look up all bookings without a code
              </Button>
            )}
            {page > 1 && (
              <Button type="button" variant="outline" onClick={() => onPageChange(1)}>
                Back to page 1
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => onStartOver()}>
              Try another email
            </Button>
          </div>
        </section>
      ) : (
        <div className="space-y-5">
          {meta && (
            <p className="text-xs text-muted-foreground">
              Showing {bookings.length} of {meta.total}{' '}
              {meta.total === 1 ? 'guest booking' : 'guest bookings'}
            </p>
          )}

          <div className="space-y-4">
            {bookings.map((booking) => (
              <BookingSummaryCard
                key={booking.orderId}
                booking={booking}
                to={`/tickets/${encodeURIComponent(booking.orderId)}`}
                fromPage={page}
              />
            ))}
          </div>

          {meta && meta.totalPages > 1 && (
            <nav
              aria-label="Guest bookings pagination"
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
                  disabled={!meta.hasPreviousPage || isFetching}
                  onClick={() => onPageChange(meta.page - 1)}
                >
                  <ChevronLeftIcon className="size-4" aria-hidden="true" />
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!meta.hasNextPage || isFetching}
                  onClick={() => onPageChange(meta.page + 1)}
                >
                  Next
                  <ChevronRightIcon className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
