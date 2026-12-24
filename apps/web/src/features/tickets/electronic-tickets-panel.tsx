import {
  MAX_TICKETS_PER_ORDER,
  type BookingDetail,
  type OrderStatus,
  type Ticket,
  type TicketAction,
} from '@repo/contracts';
import {
  CalendarDaysIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  FilmIcon,
  InfoIcon,
  Loader2Icon,
  LockIcon,
  MapPinIcon,
  OctagonXIcon,
  RefreshCwIcon,
  RotateCwIcon,
  TicketIcon,
  UsersIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import { getErrorMessage } from '@/api/errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';
import { formatDate, formatDateTime, formatTime } from '@/lib/format';
import { formatTicketCode, getTicketStatusMeta } from './ticket-format';
import { TicketQrCode } from './ticket-qr-code';
import { TicketResendControl } from './ticket-resend-control';

export type ElectronicTicketsPanelProps = {
  orderId: string;
  bookingCode: string;
  orderStatus: OrderStatus;
  screening: BookingDetail['screening'];
  ticketsIssuedAt: string | null;
  tickets: Ticket[];
  availableActions: TicketAction[];
  /** Optional loading state when parent fetches GET /orders/:id/tickets separately (#230). */
  isLoading?: boolean;
  /** Optional load error from parent ticket query. */
  error?: unknown;
  onRetry?: () => void;
  onResendTickets?: (idempotencyKey: string) => Promise<{ requestId?: string } | void>;
  onSessionExpired?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
};

function getUnpaidNotice(orderStatus: OrderStatus): { title: string; body: string } {
  switch (orderStatus) {
    case 'pending':
      return {
        title: 'Payment not completed yet',
        body: 'Electronic tickets are issued only after payment is confirmed. Complete your payment before the hold expires.',
      };
    case 'pending_payment':
      return {
        title: 'Waiting for payment confirmation',
        body: 'Electronic tickets will be issued once our server confirms your payment.',
      };
    case 'expired':
      return {
        title: 'Booking expired',
        body: 'This reservation expired before payment was completed, so no electronic tickets were issued.',
      };
    case 'cancelled':
      return {
        title: 'Booking cancelled',
        body: 'This booking was cancelled and has no valid electronic tickets.',
      };
    case 'paid':
      return {
        title: 'Electronic tickets',
        body: 'Tickets are ready below.',
      };
  }
}

function TicketsSkeleton() {
  return (
    <section
      aria-label="Loading electronic tickets"
      aria-busy="true"
      className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-6 w-24 rounded-md" />
      </div>
      <div className="grid gap-6 rounded-2xl border border-white/10 bg-panel/70 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="space-y-3">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
        <Skeleton className="mx-auto size-[220px] rounded-xl" />
      </div>
    </section>
  );
}

/**
 * Shared electronic tickets viewer and resend panel (#233).
 * Receives all booking/ticket data and server-granted `availableActions` from its parent screen
 * (#230 checkout, #232 guest lookup, #234 customer booking history) and never infers permissions
 * from the URL.
 */
export function ElectronicTicketsPanel({
  orderId,
  bookingCode,
  orderStatus,
  screening,
  ticketsIssuedAt,
  tickets,
  availableActions,
  isLoading = false,
  error = null,
  onRetry,
  onResendTickets,
  onSessionExpired,
  onRefresh,
  isRefreshing = false,
}: ElectronicTicketsPanelProps) {
  const [selection, setSelection] = useState({ forOrderId: orderId, index: 0 });
  const [copiedState, setCopiedState] = useState<{ forOrderId: string; ticketId: string } | null>(
    null,
  );
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Scope selection & copy state to orderId so switching orders immediately clears previous state.
  const selectedIndex = selection.forOrderId === orderId ? selection.index : 0;
  const copiedTicketId = copiedState?.forOrderId === orderId ? copiedState.ticketId : null;

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  if (isLoading) {
    return <TicketsSkeleton />;
  }

  if (error) {
    return (
      <section
        aria-labelledby="electronic-tickets-heading"
        className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          <TicketIcon className="size-4 text-primary" aria-hidden="true" />
          <h2 id="electronic-tickets-heading">Electronic tickets</h2>
        </div>
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertTitle>Could not load electronic tickets</AlertTitle>
          <AlertDescription className="text-error">{getErrorMessage(error)}</AlertDescription>
        </Alert>
        {onRetry && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRefreshing}
            aria-busy={isRefreshing || undefined}
            onClick={onRetry}
          >
            {isRefreshing ? (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCwIcon className="size-4" aria-hidden="true" />
            )}
            Try again
          </Button>
        )}
      </section>
    );
  }

  const canViewTickets = availableActions.includes('view_tickets');
  const canResendTickets = availableActions.includes('resend_tickets') && Boolean(onResendTickets);

  const visibleTickets = tickets.slice(0, MAX_TICKETS_PER_ORDER);
  const safeIndex =
    visibleTickets.length > 0 ? Math.min(selectedIndex, visibleTickets.length - 1) : 0;
  const activeTicket = visibleTickets[safeIndex];
  const totalSeatsCovered = visibleTickets.reduce((sum, ticket) => sum + ticket.maxOccupancy, 0);

  const handleCopyCode = (ticket: Ticket) => {
    if (!ticket.ticketCode) return;
    void navigator.clipboard
      ?.writeText(ticket.ticketCode)
      .then(() => {
        setCopiedState({ forOrderId: orderId, ticketId: ticket.ticketId });
        if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedState(null), 2000);
      })
      .catch(() => {
        toast.error('Could not copy the ticket code.');
      });
  };

  const handleSwitcherKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (visibleTickets.length <= 1) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setSelection({
        forOrderId: orderId,
        index: Math.min(visibleTickets.length - 1, safeIndex + 1),
      });
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setSelection({
        forOrderId: orderId,
        index: Math.max(0, safeIndex - 1),
      });
    }
  };

  if (orderStatus !== 'paid') {
    const notice = getUnpaidNotice(orderStatus);
    return (
      <section
        aria-labelledby="electronic-tickets-heading"
        className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          <TicketIcon className="size-4 text-primary" aria-hidden="true" />
          <h2 id="electronic-tickets-heading">Electronic tickets</h2>
        </div>
        <Alert variant="info">
          <InfoIcon aria-hidden="true" />
          <AlertTitle>{notice.title}</AlertTitle>
          <AlertDescription>{notice.body}</AlertDescription>
        </Alert>
      </section>
    );
  }

  if (ticketsIssuedAt === null) {
    return (
      <section
        aria-labelledby="electronic-tickets-heading"
        className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          <TicketIcon className="size-4 text-primary" aria-hidden="true" />
          <h2 id="electronic-tickets-heading">Electronic tickets</h2>
        </div>
        <Alert variant="info">
          <RefreshCwIcon className="text-primary" aria-hidden="true" />
          <AlertTitle>Preparing your electronic tickets</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              Payment for booking{' '}
              <strong className="font-mono text-foreground">{bookingCode}</strong> is confirmed.
              Your electronic tickets are still being issued and will appear here shortly.
            </p>
            {onRefresh && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isRefreshing}
                aria-busy={isRefreshing || undefined}
                onClick={onRefresh}
              >
                <RefreshCwIcon
                  className={cn('size-3.5', isRefreshing && 'animate-spin')}
                  aria-hidden="true"
                />
                {isRefreshing ? 'Checking...' : 'Check for tickets'}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      </section>
    );
  }

  if (!canViewTickets) {
    return (
      <section
        aria-labelledby="electronic-tickets-heading"
        className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          <TicketIcon className="size-4 text-primary" aria-hidden="true" />
          <h2 id="electronic-tickets-heading">Electronic tickets</h2>
        </div>
        <Alert variant="warning">
          <LockIcon aria-hidden="true" />
          <AlertTitle>Ticket codes are not available to view</AlertTitle>
          <AlertDescription>
            This session does not currently have permission to display entry QR codes for booking{' '}
            <strong className="font-mono text-foreground">{bookingCode}</strong>.
          </AlertDescription>
        </Alert>
        {onResendTickets && (
          <TicketResendControl
            orderId={orderId}
            canResend={canResendTickets}
            onResend={onResendTickets}
            onSessionExpired={onSessionExpired}
          />
        )}
      </section>
    );
  }

  if (visibleTickets.length === 0 || !activeTicket) {
    return (
      <section
        aria-labelledby="electronic-tickets-heading"
        className="space-y-4 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
      >
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          <TicketIcon className="size-4 text-primary" aria-hidden="true" />
          <h2 id="electronic-tickets-heading">Electronic tickets</h2>
        </div>
        <Alert variant="info">
          <InfoIcon aria-hidden="true" />
          <AlertTitle>No ticket details available</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              Ticket details for booking{' '}
              <strong className="font-mono text-foreground">{bookingCode}</strong> are not available
              right now. Refresh to check again or request an email copy.
            </p>
            {onRefresh && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isRefreshing}
                aria-busy={isRefreshing || undefined}
                onClick={onRefresh}
              >
                <RefreshCwIcon
                  className={cn('size-3.5', isRefreshing && 'animate-spin')}
                  aria-hidden="true"
                />
                {isRefreshing ? 'Refreshing...' : 'Refresh tickets'}
              </Button>
            )}
          </AlertDescription>
        </Alert>
        {onResendTickets && (
          <TicketResendControl
            orderId={orderId}
            canResend={canResendTickets}
            onResend={onResendTickets}
            onSessionExpired={onSessionExpired}
          />
        )}
      </section>
    );
  }

  const ticketStatusMeta = getTicketStatusMeta(activeTicket.status);
  const showManualCode = activeTicket.status === 'issued' && activeTicket.ticketCode !== null;

  return (
    <section
      aria-labelledby="electronic-tickets-heading"
      className="space-y-5 rounded-2xl border border-white/10 bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            <TicketIcon className="size-4 text-primary" aria-hidden="true" />
            <h2 id="electronic-tickets-heading">Electronic tickets</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            {visibleTickets.length} {visibleTickets.length === 1 ? 'ticket' : 'tickets'}
            {totalSeatsCovered > visibleTickets.length
              ? ` · ${totalSeatsCovered} guests covered`
              : ''}
            {' · '}Issued {formatDateTime(ticketsIssuedAt)}
          </p>
        </div>

        <span className="rounded-md border border-white/10 bg-panel px-2.5 py-1 font-mono text-xs font-semibold text-foreground">
          {bookingCode}
        </span>
      </div>

      {/* Seat / ticket switcher for multi-ticket bookings (mobile & keyboard friendly) */}
      {visibleTickets.length > 1 && (
        <div className="space-y-2.5" onKeyDown={handleSwitcherKeyDown}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground" aria-live="polite">
              Ticket {safeIndex + 1} of {visibleTickets.length}
            </p>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Previous ticket"
                disabled={safeIndex === 0}
                onClick={() =>
                  setSelection({ forOrderId: orderId, index: Math.max(0, safeIndex - 1) })
                }
              >
                <ChevronLeftIcon className="size-4" aria-hidden="true" />
                <span className="sr-only sm:not-sr-only">Prev</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Next ticket"
                disabled={safeIndex === visibleTickets.length - 1}
                onClick={() =>
                  setSelection({
                    forOrderId: orderId,
                    index: Math.min(visibleTickets.length - 1, safeIndex + 1),
                  })
                }
              >
                <span className="sr-only sm:not-sr-only">Next</span>
                <ChevronRightIcon className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div role="group" aria-label="Select ticket by seat" className="flex flex-wrap gap-2">
            {visibleTickets.map((ticket, index) => {
              const isSelected = index === safeIndex;
              return (
                <button
                  key={ticket.ticketId}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelection({ forOrderId: orderId, index })}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    isSelected
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-white/10 bg-panel/70 text-soft-foreground hover:border-white/25 hover:text-foreground',
                  )}
                >
                  <span>Seat {ticket.seatLabel}</span>
                  <span className="text-[10px] uppercase opacity-75">{ticket.seatTypeCode}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active electronic ticket card */}
      <article
        key={activeTicket.ticketId}
        aria-label={`Ticket for seat ${activeTicket.seatLabel}`}
        className="overflow-hidden rounded-2xl border border-white/10 bg-panel/70"
      >
        <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
          {/* Screening & seat details */}
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold',
                  ticketStatusMeta.badgeClass,
                )}
              >
                {ticketStatusMeta.label}
              </span>
              <span className="rounded-md bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-foreground">
                Seat {activeTicket.seatLabel}
              </span>
              <span className="rounded-md border border-white/10 bg-surface-2 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-soft-foreground uppercase">
                {activeTicket.seatTypeCode}
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <FilmIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>Movie</span>
              </div>
              <h3 className="text-lg font-extrabold tracking-tight break-words text-foreground sm:text-xl">
                {screening.movieTitle || 'Untitled screening'}
              </h3>
            </div>

            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div className="flex items-start gap-2">
                <MapPinIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Cinema &amp; room</dt>
                  <dd className="font-semibold break-words text-foreground">
                    {[screening.cinemaName, screening.roomName].filter(Boolean).join(' · ') || '—'}
                  </dd>
                </div>
              </div>

              <div className="flex items-start gap-2">
                <CalendarDaysIcon
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Showtime</dt>
                  <dd className="flex flex-wrap items-center gap-x-2 font-semibold text-foreground">
                    <span>{formatDate(screening.startAt)}</span>
                    <span className="inline-flex items-center gap-1 text-primary tabular-nums">
                      <ClockIcon className="size-3.5" aria-hidden="true" />
                      {formatTime(screening.startAt)}
                    </span>
                  </dd>
                </div>
              </div>
            </dl>

            {activeTicket.maxOccupancy > 1 && (
              <p className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-surface/80 px-3 py-1.5 text-xs text-soft-foreground">
                <UsersIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>
                  Covers {activeTicket.maxOccupancy} guests — scan this ticket once for the whole
                  seat.
                </span>
              </p>
            )}

            {/* Manual fallback code (only for valid issued tickets with a server-provided code) */}
            {showManualCode && activeTicket.ticketCode && (
              <div className="space-y-1.5 rounded-xl border border-white/10 bg-surface/90 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Manual entry code
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    aria-label={`Copy ticket code for seat ${activeTicket.seatLabel}`}
                    onClick={() => handleCopyCode(activeTicket)}
                  >
                    {copiedTicketId === activeTicket.ticketId ? (
                      <>
                        <CheckIcon className="size-3.5 text-success" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <CopyIcon className="size-3.5" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
                <p
                  data-testid="ticket-manual-code"
                  className="font-mono text-base font-bold tracking-wider break-all text-foreground select-all"
                >
                  {formatTicketCode(activeTicket.ticketCode)}
                </p>
              </div>
            )}
          </div>

          {/* Entry QR code */}
          <div className="flex flex-col items-center gap-2">
            <TicketQrCode
              payload={activeTicket.qrPayload}
              seatLabel={activeTicket.seatLabel}
              status={activeTicket.status}
            />
            {activeTicket.status === 'issued' && activeTicket.qrPayload && (
              <p className="text-center text-xs text-muted-foreground">
                Present this QR at the cinema entrance
              </p>
            )}
          </div>
        </div>
      </article>

      {onResendTickets && (
        <TicketResendControl
          orderId={orderId}
          canResend={canResendTickets}
          onResend={onResendTickets}
          onSessionExpired={onSessionExpired}
        />
      )}
    </section>
  );
}
