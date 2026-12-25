import { CheckIcon, PrinterIcon, RotateCwIcon, SearchIcon } from 'lucide-react';
import { useRef, useState } from 'react';

import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import { NoCinemaAssigned } from '@/features/staff/working-cinema';
import { cn } from '@/lib/cn';
import { formatDateTime, formatTime } from '@/lib/format';

import {
  collectConcessions,
  fetchPrintableTickets,
  lookupOrder,
  normalizeBookingCode,
  type CounterOrder,
  type PrintableTickets,
} from './counter.api';
import { PrintableTicketsSheet } from './printable-tickets-sheet';

type Notice = {
  kind: 'success' | 'warning' | 'error';
  text: string;
  needsRefresh?: boolean;
};

const STATUS_LABEL: Record<CounterOrder['status'], string> = {
  pending: 'Pending',
  pending_payment: 'Awaiting payment',
  paid: 'Paid',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

const NOT_PAID_REASON: Partial<Record<CounterOrder['status'], string>> = {
  pending: 'Payment not completed',
  pending_payment: 'Payment not completed',
  expired: 'Order expired',
  cancelled: 'Order cancelled',
};

export type CounterPageProps = {
  lookupFn?: typeof lookupOrder;
  fetchPrintableTicketsFn?: typeof fetchPrintableTickets;
  collectConcessionsFn?: typeof collectConcessions;
  printFn?: () => void;
};

function defaultPrint() {
  window.print();
}

export function CounterPage({
  lookupFn = lookupOrder,
  fetchPrintableTicketsFn = fetchPrintableTickets,
  collectConcessionsFn = collectConcessions,
  printFn = defaultPrint,
}: CounterPageProps = {}) {
  const { working, cinemaName } = useWorkingCinema();

  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const [order, setOrder] = useState<CounterOrder | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<unknown>(null);
  const [lastCode, setLastCode] = useState('');

  const [printableTickets, setPrintableTickets] = useState<PrintableTickets | null>(null);
  const [isLoadingTickets, setIsLoadingTickets] = useState(false);
  const [printError, setPrintError] = useState<string | null>(null);

  const [isCollecting, setIsCollecting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // Monotonic token so older slow responses can never overwrite a newer lookup or cleared screen.
  const lookupSeqRef = useRef(0);
  const collectingRef = useRef(false);

  const runLookup = async (code: string) => {
    const seq = ++lookupSeqRef.current;
    setLastCode(code);
    setOrder(null);
    setPrintableTickets(null);
    setLookupError(null);
    setPrintError(null);
    setNotice(null);
    setIsLookingUp(true);
    try {
      const found = await lookupFn({ bookingCode: code });
      if (seq !== lookupSeqRef.current) return;
      setOrder(found);
    } catch (error) {
      if (seq !== lookupSeqRef.current) return;
      setLookupError(error);
    } finally {
      if (seq === lookupSeqRef.current) setIsLookingUp(false);
    }
  };

  const submit = () => {
    if (collectingRef.current) return;
    const code = normalizeBookingCode(input);
    if (!code) return;
    void runLookup(code);
  };

  const lookupNew = () => {
    if (collectingRef.current) return;
    lookupSeqRef.current += 1;
    setLastCode('');
    setInput('');
    setOrder(null);
    setPrintableTickets(null);
    setLookupError(null);
    setPrintError(null);
    setNotice(null);
    setIsLookingUp(false);
    inputRef.current?.focus();
  };

  const refreshOrder = async (bookingCode: string): Promise<CounterOrder | null> => {
    const seq = lookupSeqRef.current;
    try {
      const fresh = await lookupFn({ bookingCode });
      if (seq !== lookupSeqRef.current) return null;
      setOrder(fresh);
      return fresh;
    } catch {
      return null;
    }
  };

  const openPrintPreview = async () => {
    if (!order || isLoadingTickets) return;
    const seq = lookupSeqRef.current;
    setIsLoadingTickets(true);
    setPrintError(null);
    try {
      const tickets = await fetchPrintableTicketsFn({ orderId: order.orderId });
      if (seq !== lookupSeqRef.current) return;
      setPrintableTickets(tickets);
    } catch (error) {
      if (seq !== lookupSeqRef.current) return;
      if (error instanceof ApiError) {
        if (error.code === 'ORDER.NOT_FOUND' || error.status === 404) {
          setPrintError('Order not found at this cinema.');
        } else if (error.code === 'ORDER.INVALID_STATUS') {
          setPrintError('Only paid orders can print paper tickets.');
        } else if (error.code === 'ORDER.TICKETS_NOT_ISSUED') {
          setPrintError(getErrorMessage(error));
        } else {
          setPrintError(getErrorMessage(error));
        }
      } else {
        setPrintError('Could not load printable tickets. Check your connection and try again.');
      }
    } finally {
      if (seq === lookupSeqRef.current) setIsLoadingTickets(false);
    }
  };

  const handleCollectConcessions = async () => {
    if (collectingRef.current || !order) return;
    const seq = lookupSeqRef.current;
    const targetOrder = order;
    collectingRef.current = true;
    setIsCollecting(true);
    setNotice(null);
    try {
      const collected = await collectConcessionsFn({ orderId: targetOrder.orderId });
      if (seq !== lookupSeqRef.current) return;
      setOrder((prev) =>
        prev && prev.orderId === targetOrder.orderId
          ? {
              ...prev,
              concessionsCollectedAt: collected.concessionsCollectedAt,
              concessionsCollectedBy: collected.concessionsCollectedBy,
              canCollectConcessions: false,
            }
          : prev,
      );
      setNotice({
        kind: 'success',
        text: `Concessions handed over at ${formatTime(collected.concessionsCollectedAt)}.`,
      });
    } catch (error) {
      if (seq !== lookupSeqRef.current) return;
      // Always re-read the order before allowing another attempt, because a lost
      // response or race with another counter may already have recorded handover.
      const fresh = await refreshOrder(targetOrder.bookingCode);
      if (seq !== lookupSeqRef.current) return;

      if (error instanceof ApiError) {
        if (error.status === 409 && error.code === 'ORDER.CONCESSIONS_COLLECTED') {
          const by = fresh?.concessionsCollectedBy?.fullName;
          const at = fresh?.concessionsCollectedAt;
          setNotice({
            kind: 'warning',
            text:
              by && at
                ? `Already handed over by ${by} at ${formatTime(at)}.`
                : getErrorMessage(error),
          });
          return;
        }
        if (
          error.code === 'ORDER.OUTSIDE_COLLECTION_WINDOW' ||
          error.code === 'ORDER.NO_CONCESSIONS' ||
          error.code === 'ORDER.INVALID_STATUS' ||
          error.status === 429
        ) {
          setNotice({ kind: 'warning', text: getErrorMessage(error) });
          return;
        }
        if (error.status === 404 || error.code === 'ORDER.NOT_FOUND') {
          setNotice({ kind: 'error', text: 'Order not found.' });
          return;
        }
      }

      if (fresh?.concessionsCollectedAt) {
        setNotice({
          kind: 'success',
          text: `Concessions were already recorded at ${formatTime(fresh.concessionsCollectedAt)}.`,
        });
      } else if (fresh) {
        setNotice({
          kind: 'warning',
          text: 'No response from server. Order was refreshed and concessions are not marked collected yet.',
        });
      } else {
        setNotice({
          kind: 'warning',
          text: 'Could not confirm whether concessions were handed over. Refresh the order before trying again.',
          needsRefresh: true,
        });
      }
    } finally {
      collectingRef.current = false;
      setIsCollecting(false);
    }
  };

  if (working.mode === 'missing') {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Counter</h1>
        <NoCinemaAssigned />
      </div>
    );
  }

  const lookupErrorMessage = (() => {
    if (!lookupError) return null;
    if (lookupError instanceof ApiError) {
      if (lookupError.status === 404 || lookupError.code === 'ORDER.NOT_FOUND') {
        return 'Order not found.';
      }
      if (lookupError.status === 400 || lookupError.code === 'COMMON.VALIDATION') {
        return 'Enter a valid 10-character booking code.';
      }
      if (lookupError.status === 429) {
        return getErrorMessage(lookupError);
      }
    }
    return 'Could not look up the order. Check your connection and try again.';
  })();

  const isLookupRetriable =
    lookupError !== null &&
    !(
      lookupError instanceof ApiError &&
      (lookupError.status === 404 || lookupError.status === 400)
    );

  const canHandOverConcessions =
    Boolean(order?.canCollectConcessions) && !isCollecting && !notice?.needsRefresh;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <h1 className="text-2xl font-semibold">Counter</h1>
        {cinemaName ? <span className="text-sm text-muted-foreground">at {cinemaName}</span> : null}
      </div>

      <form
        className="flex max-w-md items-end gap-2 print:hidden"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex-1 space-y-1.5">
          <label htmlFor="counter-code" className="text-sm font-medium">
            Booking code
          </label>
          <Input
            id="counter-code"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="e.g. K7M2P9XQ4T"
            autoComplete="off"
          />
        </div>
        <Button type="submit" disabled={isCollecting || !normalizeBookingCode(input)}>
          <SearchIcon className="mr-1.5 size-4" aria-hidden="true" />
          Search
        </Button>
      </form>

      <div aria-live="polite" className="space-y-4">
        {isLookingUp ? (
          <div className="space-y-2 print:hidden" aria-label="Looking up order">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-24 w-full max-w-lg" />
          </div>
        ) : lookupErrorMessage ? (
          <Alert
            variant={
              lookupError instanceof ApiError && lookupError.status === 404 ? 'info' : 'error'
            }
            className="max-w-lg print:hidden"
          >
            <AlertTitle>
              {lookupError instanceof ApiError && lookupError.status === 404
                ? 'Order not found'
                : 'Lookup failed'}
            </AlertTitle>
            <AlertDescription>{lookupErrorMessage}</AlertDescription>
            {isLookupRetriable && lastCode ? (
              <Button
                variant="outline"
                size="sm"
                className="mt-2 w-fit"
                onClick={() => void runLookup(lastCode)}
              >
                Try again
              </Button>
            ) : null}
          </Alert>
        ) : null}

        {notice ? (
          <div
            role="status"
            className={cn(
              'flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm print:hidden',
              notice.kind === 'success' &&
                'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
              notice.kind === 'warning' && 'border-warning/30 bg-warning/10 text-warning',
              notice.kind === 'error' && 'border-error/30 bg-destructive/10 text-error',
            )}
          >
            <span>{notice.text}</span>
            {notice.needsRefresh && order ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void refreshOrder(order.bookingCode).then((fresh) => {
                    if (fresh) {
                      setNotice(
                        fresh.concessionsCollectedAt
                          ? {
                              kind: 'success',
                              text: `Concessions were already recorded at ${formatTime(fresh.concessionsCollectedAt)}.`,
                            }
                          : {
                              kind: 'warning',
                              text: 'Order refreshed. Concessions have not been collected yet.',
                            },
                      );
                    }
                  });
                }}
              >
                Refresh order
              </Button>
            ) : null}
          </div>
        ) : null}

        {order ? (
          <div className="max-w-2xl space-y-5 rounded-xl border border-border bg-panel p-4 sm:p-6 print:hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="font-mono text-lg font-semibold">{order.bookingCode}</p>
                <p className="text-sm text-muted-foreground">
                  {order.screening.movieTitle} · {order.screening.cinemaName} ·{' '}
                  {order.screening.roomName} · {formatDateTime(order.screening.startAt)}
                </p>
              </div>
              <span className="rounded-full border border-border px-2.5 py-0.5 text-xs font-medium">
                {STATUS_LABEL[order.status]}
              </span>
            </div>

            {NOT_PAID_REASON[order.status] ? (
              <p className="text-sm text-muted-foreground">{NOT_PAID_REASON[order.status]}</p>
            ) : null}

            <section className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Tickets
              </h2>
              <ul className="space-y-1 text-sm">
                {order.seats.map((seat) => (
                  <li key={seat.seatLabel} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {seat.seatLabel} ({seat.seatTypeCode})
                    </span>
                    {seat.maxOccupancy > 1 ? (
                      <span className="text-xs text-muted-foreground">
                        Admits {seat.maxOccupancy}
                      </span>
                    ) : null}
                    {seat.checkedInAt ? (
                      <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
                        Checked in at {formatTime(seat.checkedInAt)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>

              {order.canPrintTickets ? (
                <div className="pt-1">
                  <Button
                    size="sm"
                    onClick={() => void openPrintPreview()}
                    disabled={isLoadingTickets}
                  >
                    {isLoadingTickets ? (
                      <RotateCwIcon className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <PrinterIcon className="mr-1.5 size-4" aria-hidden="true" />
                    )}
                    {printableTickets ? 'Reprint tickets' : 'Print tickets'}
                  </Button>
                </div>
              ) : order.status === 'paid' ? (
                <p className="text-sm text-muted-foreground">
                  All tickets have already been checked in and cannot be reprinted.
                </p>
              ) : null}

              {printError ? (
                <p role="alert" className="text-sm text-error">
                  {printError}
                </p>
              ) : null}
            </section>

            <section className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Concessions
              </h2>
              {order.concessions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No concessions in this order</p>
              ) : (
                <>
                  <ul className="text-sm">
                    {order.concessions.map((c) => (
                      <li key={c.label}>
                        {c.quantity} × {c.label}
                      </li>
                    ))}
                  </ul>
                  {order.concessionsCollectedAt ? (
                    <p className="flex items-center gap-1.5 text-sm text-emerald-400">
                      <CheckIcon className="size-4" aria-hidden="true" />
                      Collected at {formatTime(order.concessionsCollectedAt)} by{' '}
                      {order.concessionsCollectedBy?.fullName ?? 'staff'}
                    </p>
                  ) : order.canCollectConcessions ? (
                    <ConfirmDialog
                      trigger={
                        <Button size="sm" disabled={!canHandOverConcessions}>
                          {isCollecting ? 'Handing over…' : 'Hand over concessions'}
                        </Button>
                      }
                      title="Hand over concessions"
                      confirmLabel="Hand over"
                      onConfirm={handleCollectConcessions}
                    >
                      <ul className="list-inside list-disc">
                        {order.concessions.map((c) => (
                          <li key={c.label}>
                            {c.quantity} × {c.label}
                          </li>
                        ))}
                      </ul>
                    </ConfirmDialog>
                  ) : order.status === 'paid' ? (
                    <p className="text-sm text-muted-foreground">
                      Concessions can only be handed over within 24 hours before the screening until
                      it ends.
                    </p>
                  ) : null}
                </>
              )}
            </section>

            <Button variant="outline" size="sm" onClick={lookupNew} disabled={isCollecting}>
              Look up another order
            </Button>
          </div>
        ) : null}

        {printableTickets ? (
          <PrintableTicketsSheet
            data={printableTickets}
            onPrint={printFn}
            onClose={() => setPrintableTickets(null)}
          />
        ) : null}
      </div>
    </div>
  );
}
