import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckIcon, SearchIcon } from 'lucide-react';
import { useRef, useState } from 'react';

import { ApiError } from '@/api/client';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import { WorkingCinemaEmpty, WorkingCinemaSelect } from '@/features/staff/working-cinema';
import { cn } from '@/lib/cn';
import { formatDateTime, formatTime } from '@/lib/format';

import {
  collectConcessions,
  collectTickets,
  lookupOrder,
  normalizeBookingCode,
  type CounterOrder,
} from './counter.api';

type ActionType = 'tickets' | 'concessions';
type Attempt = { type: ActionType; key: string; phase: 'sending' | 'failed' };
type Notice = { kind: 'success' | 'conflict' | 'error'; text: string };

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

const collectedAt = (o: CounterOrder, type: ActionType) =>
  type === 'tickets' ? o.ticketsCollectedAt : o.concessionsCollectedAt;
const collectedBy = (o: CounterOrder, type: ActionType) =>
  type === 'tickets' ? o.ticketsCollectedBy : o.concessionsCollectedBy;
const actionLabel = (type: ActionType) => (type === 'tickets' ? 'Tickets' : 'Concessions');

export type CounterPageProps = {
  lookupFn?: typeof lookupOrder;
  collectTicketsFn?: typeof collectTickets;
  collectConcessionsFn?: typeof collectConcessions;
};

export function CounterPage({
  lookupFn = lookupOrder,
  collectTicketsFn = collectTickets,
  collectConcessionsFn = collectConcessions,
}: CounterPageProps) {
  const { working, cinemaId, cinemaName } = useWorkingCinema();
  const qc = useQueryClient();

  const [input, setInput] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const [submitted, setSubmitted] = useState('');
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const sendingRef = useRef(false);

  const queryKey = ['counter', cinemaId, submitted] as const;
  const orderQuery = useQuery({
    queryKey,
    queryFn: () => lookupFn({ bookingCode: submitted, cinemaId: cinemaId! }),
    enabled: Boolean(submitted && cinemaId),
    retry: false,
  });
  const order = orderQuery.data ?? null;

  const submit = () => {
    if (sendingRef.current) return;
    const code = normalizeBookingCode(input);
    if (!code) return;
    setNotice(null);
    setAttempt(null);
    setSubmitted(code);
  };

  const lookupNew = () => {
    setSubmitted('');
    setInput('');
    setAttempt(null);
    setNotice(null);
    inputRef.current?.focus();
  };

  const noticeFor = (kind: Notice['kind'], type: ActionType, o: CounterOrder | null): Notice => {
    const label = actionLabel(type);
    if (kind === 'success')
      return {
        kind,
        text: `${label} handed over${o ? ` at ${formatTime(collectedAt(o, type)!)}` : ''}`,
      };
    if (kind === 'conflict' && o && collectedAt(o, type))
      return {
        kind,
        text: `Already handed over by ${collectedBy(o, type)} at ${formatTime(collectedAt(o, type)!)}`,
      };
    return { kind, text: 'Could not confirm — check the status and try again' };
  };

  const perform = async (type: ActionType, key?: string) => {
    if (sendingRef.current || !order) return;
    sendingRef.current = true;
    const idempotencyKey = key ?? crypto.randomUUID();
    setAttempt({ type, key: idempotencyKey, phase: 'sending' });
    try {
      const call =
        type === 'tickets'
          ? collectTicketsFn({ orderId: order.orderId, cinemaId: cinemaId!, idempotencyKey })
          : collectConcessionsFn({ orderId: order.orderId, cinemaId: cinemaId!, idempotencyKey });
      const updated = await call;
      qc.setQueryData(queryKey, updated);
      setAttempt(null);
      setNotice(noticeFor('success', type, updated));
      return;
    } catch (error) {
      // Re-read before claiming anything — the server may still have collected.
      let fresh: CounterOrder | null = null;
      try {
        fresh = (await orderQuery.refetch()).data ?? null;
      } catch {
        // lookup failing too — fall through to the retry state
      }
      if (error instanceof ApiError && error.status === 409) {
        setNotice(noticeFor('conflict', type, fresh ?? order));
        setAttempt(null);
      } else if (fresh && collectedAt(fresh, type)) {
        setNotice(noticeFor('success', type, fresh));
        setAttempt(null);
      } else {
        setNotice(noticeFor('error', type, null));
        setAttempt({ type, key: idempotencyKey, phase: 'failed' });
      }
    } finally {
      sendingRef.current = false;
    }
  };

  const sending = attempt?.phase === 'sending';

  if (!cinemaId) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">Counter</h1>
        <WorkingCinemaSelect />
        {working.mode === 'missing' ? (
          <WorkingCinemaEmpty />
        ) : (
          <p className="text-sm text-muted-foreground">
            Select a working cinema to look up an order.
          </p>
        )}
      </div>
    );
  }

  const lookupError = orderQuery.error;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Counter</h1>
        {working.mode === 'select' ? (
          <WorkingCinemaSelect />
        ) : (
          <span className="text-sm text-muted-foreground">at {cinemaName}</span>
        )}
      </div>

      <form
        className="flex max-w-md items-end gap-2"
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
            placeholder="e.g. BKG-FULL-001"
            autoComplete="off"
          />
        </div>
        <Button type="submit" disabled={sending || !normalizeBookingCode(input)}>
          <SearchIcon className="mr-1.5 size-4" aria-hidden />
          Search
        </Button>
      </form>

      <div aria-live="polite">
        {orderQuery.isFetching && !order ? (
          <div className="space-y-2" aria-label="Looking up order">
            <Skeleton className="h-6 w-40" />
            <Skeleton className="h-24 w-full max-w-lg" />
          </div>
        ) : lookupError instanceof ApiError && lookupError.status === 404 ? (
          <p className="rounded-md border border-border p-4 text-sm">Order not found</p>
        ) : lookupError ? (
          <div className="space-y-2 rounded-md border border-border p-4">
            <p className="text-sm">Could not look up the order. Check the code and try again.</p>
            <Button variant="outline" size="sm" onClick={() => void orderQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : null}

        {notice ? (
          <p
            className={cn(
              'mb-4 rounded-md border p-3 text-sm',
              notice.kind === 'success' && 'border-emerald-300 bg-emerald-50 text-emerald-800',
              notice.kind === 'conflict' && 'border-amber-300 bg-amber-50 text-amber-800',
              notice.kind === 'error' && 'border-destructive/40 bg-destructive/10 text-destructive',
            )}
          >
            {notice.text}
            {attempt?.phase === 'failed' ? (
              <Button
                variant="outline"
                size="sm"
                className="ml-3"
                onClick={() => void perform(attempt.type, attempt.key)}
              >
                Try again
              </Button>
            ) : null}
          </p>
        ) : null}

        {order ? (
          <div className="max-w-2xl space-y-5 rounded-md border border-border p-4 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-lg font-semibold">{order.bookingCode}</p>
                <p className="text-sm text-muted-foreground">{order.customerName}</p>
              </div>
              <span className="rounded-full border border-border px-2.5 py-0.5 text-xs font-medium">
                {STATUS_LABEL[order.status]}
              </span>
            </div>
            <p className="text-sm">
              {order.movieTitle} · {order.roomName} · {formatDateTime(order.showtimeStartAt)}
            </p>

            {NOT_PAID_REASON[order.status] ? (
              <p className="text-sm text-muted-foreground">{NOT_PAID_REASON[order.status]}</p>
            ) : null}

            <section className="space-y-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Tickets
              </h2>
              <p className="text-sm">{order.seats.map((s) => s.label).join(', ')}</p>
              {order.ticketsCollectedAt ? (
                <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                  <CheckIcon className="size-4" aria-hidden />
                  Collected at {formatTime(order.ticketsCollectedAt)} by{' '}
                  {order.ticketsCollectedBy ?? 'staff'}
                </p>
              ) : order.status === 'paid' ? (
                <ConfirmDialog
                  trigger={<Button size="sm">Hand over tickets</Button>}
                  title="Hand over tickets"
                  confirmLabel="Hand over"
                  onConfirm={() => perform('tickets')}
                >
                  <p>
                    Give the customer tickets for seats{' '}
                    <strong>{order.seats.map((s) => s.label).join(', ')}</strong>?
                  </p>
                </ConfirmDialog>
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
                    <p className="flex items-center gap-1.5 text-sm text-emerald-700">
                      <CheckIcon className="size-4" aria-hidden />
                      Collected at {formatTime(order.concessionsCollectedAt)} by{' '}
                      {order.concessionsCollectedBy ?? 'staff'}
                    </p>
                  ) : order.status === 'paid' ? (
                    <ConfirmDialog
                      trigger={<Button size="sm">Hand over concessions</Button>}
                      title="Hand over concessions"
                      confirmLabel="Hand over"
                      onConfirm={() => perform('concessions')}
                    >
                      <ul className="list-inside list-disc">
                        {order.concessions.map((c) => (
                          <li key={c.label}>
                            {c.quantity} × {c.label}
                          </li>
                        ))}
                      </ul>
                    </ConfirmDialog>
                  ) : null}
                </>
              )}
            </section>

            <Button variant="outline" size="sm" onClick={lookupNew} disabled={sending}>
              Look up another order
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
