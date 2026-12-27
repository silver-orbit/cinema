import { useMutation } from '@tanstack/react-query';
import { CheckIcon, Loader2Icon, PrinterIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import {
  collectOrderConcessions,
  getPrintableTickets,
} from '@/api/generated/endpoints/orders/orders';
import type { CounterOrderDto } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { getOrderStatusBadge } from '@/features/bookings';
import { staffRequest } from '@/features/staff/request-timeout';
import { cn } from '@/lib/cn';
import { formatDateMinute } from '@/lib/format';
import { counterErrorMessage, findOrder } from './counter.api';
import { PrintableTicketsSheet } from './printable-tickets-sheet';

type CounterOrderCardProps = {
  found: CounterOrderDto;
  onLookUpAnother: () => void;
};

export function CounterOrderCard({ found, onLookUpAnother }: CounterOrderCardProps) {
  const { t } = useTranslation('staff');
  const [order, setOrder] = useState(found);
  const [handOverIssue, setHandOverIssue] = useState('');
  const reload = useMutation({
    mutationFn: () => findOrder(order.bookingCode),
    onSuccess: setOrder,
  });
  const print = useMutation({
    mutationFn: () => getPrintableTickets(order.orderId, staffRequest()),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) reload.mutate();
    },
  });

  const handOver = async () => {
    setHandOverIssue('');
    try {
      const { data } = await collectOrderConcessions(order.orderId, staffRequest());
      setOrder({ ...order, ...data, canCollectConcessions: false });
    } catch (error) {
      // The answer may be lost, or another counter was faster, so read the order again.
      const latest = await reload.mutateAsync().catch(() => undefined);
      setHandOverIssue(
        latest?.concessionsCollectedAt
          ? t('These concessions are already recorded as handed over.')
          : counterErrorMessage(error),
      );
    }
  };

  const refresh = () => {
    setHandOverIssue('');
    reload.mutate();
  };

  const { screening } = order;
  const badge = getOrderStatusBadge(order.status);
  return (
    <div className="grid gap-4">
      <section
        aria-label={t('Order')}
        className="grid gap-5 rounded-xl border border-border bg-panel p-4 sm:p-6 print:hidden"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-mono text-lg font-semibold">{order.bookingCode}</h2>
            <p className="font-medium">{screening.movieTitle}</p>
            <p className="text-sm text-muted-foreground">
              {formatDateMinute(screening.startAt)}, {screening.roomName}, {screening.cinemaName}
            </p>
          </div>
          <span className={cn('rounded-full border px-2.5 py-0.5 text-xs', badge.className)}>
            {/* i18n-dynamic */}
            {t(badge.label, { ns: 'account' })}
          </span>
        </div>

        {reload.isError && (
          <Alert variant="warning">
            <AlertDescription>
              {t(
                'This order could not be refreshed and may be out of date. Refresh it before handing anything over.',
              )}
              <Button variant="outline" size="sm" onClick={refresh}>
                {t('Refresh order')}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-2">
          <h3 className="font-semibold">{t('Tickets')}</h3>
          <ul className="grid gap-1 text-sm">
            {order.seats.map((seat) => (
              <li key={seat.seatLabel}>
                {seat.seatLabel} ({/* i18n-dynamic */}
                {t(seat.seatTypeCode)}
                {seat.maxOccupancy > 1 &&
                  `, ${t('admits {{guests}}', { guests: seat.maxOccupancy })}`}
                )
                {seat.checkedInAt && (
                  <span className="text-muted-foreground">
                    , {t('checked in {{time}}', { time: formatDateMinute(seat.checkedInAt) })}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {order.canPrintTickets ? (
            <Button
              size="sm"
              className="w-fit"
              disabled={print.isPending}
              onClick={() => print.mutate()}
            >
              {print.isPending ? (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <PrinterIcon className="size-4" aria-hidden="true" />
              )}
              {t('Prepare paper tickets')}
            </Button>
          ) : (
            order.status === 'paid' && (
              <p className="text-sm text-muted-foreground">
                {order.seats.every((seat) => seat.checkedInAt)
                  ? t('Every ticket has been used, so there is nothing to print.')
                  : t('Tickets have not been issued for this order yet.')}
              </p>
            )
          )}
          {print.isError && (
            <p role="alert" className="text-sm text-error">
              {counterErrorMessage(print.error)}
            </p>
          )}
        </div>

        <div className="grid gap-2">
          <h3 className="font-semibold">{t('Concessions')}</h3>
          <ConcessionList items={order.concessions} />
          {order.concessionsCollectedAt && (
            <p className="flex items-center gap-1.5 text-sm text-success">
              <CheckIcon className="size-4" aria-hidden="true" />
              {t('Handed over {{time}} by {{name}}', {
                time: formatDateMinute(order.concessionsCollectedAt),
                name: order.concessionsCollectedBy?.fullName ?? t('staff'),
              })}
            </p>
          )}
          {order.canCollectConcessions && (
            <ConfirmDialog
              trigger={
                <Button size="sm" className="w-fit" disabled={reload.isPending || reload.isError}>
                  {t('Hand over concessions')}
                </Button>
              }
              title={t('Hand over these concessions?')}
              description={t('This can be recorded once per order.')}
              confirmLabel={t('Hand over')}
              onConfirm={handOver}
            >
              <ConcessionList items={order.concessions} />
            </ConfirmDialog>
          )}
          {isWaitingForWindow(order) && (
            <p className="text-sm text-muted-foreground">
              {t(
                'Concessions can be handed over from 24 hours before the screening until it ends.',
              )}
            </p>
          )}
          {handOverIssue && (
            <p role="alert" className="text-sm text-warning">
              {handOverIssue}
            </p>
          )}
        </div>

        <Button variant="outline" size="sm" className="w-fit" onClick={onLookUpAnother}>
          {t('Look up another order')}
        </Button>
      </section>

      {print.isSuccess && <PrintableTicketsSheet sheet={print.data.data} onClose={print.reset} />}
    </div>
  );
}

function isWaitingForWindow(order: CounterOrderDto) {
  return (
    order.status === 'paid' &&
    order.concessions.length > 0 &&
    !order.concessionsCollectedAt &&
    !order.canCollectConcessions
  );
}

function ConcessionList({ items }: { items: CounterOrderDto['concessions'] }) {
  const { t } = useTranslation('staff');
  if (!items.length)
    return <p className="text-sm text-muted-foreground">{t('No concessions in this order.')}</p>;
  return (
    <ul className="grid gap-1 text-sm">
      {items.map((item) => (
        <li key={item.label}>
          {item.quantity} × {item.label}
        </li>
      ))}
    </ul>
  );
}
