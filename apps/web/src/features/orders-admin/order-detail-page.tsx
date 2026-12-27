import type { RefundStatus } from '@repo/contracts';
import {
  ArrowLeftIcon,
  CircleCheckIcon,
  ClockIcon,
  CreditCardIcon,
  PopcornIcon,
  ReceiptIcon,
  RotateCcwIcon,
  ScanLineIcon,
  ShoppingCartIcon,
  TicketIcon,
  XCircleIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import type {
  AdminOrderDto,
  AdminOrderDtoRefundsItemSource,
  AdminOrderDtoTicketsItem,
  AdminOrderDtoTicketsItemStatus,
  AdminOrderDtoTimelineItemType,
} from '@/api/generated/model';
import { PageLoading } from '@/components/page-loading';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useSession } from '@/features/auth/session';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { OrderStatusBadge } from './order-status-badge';
import { useAdminOrderDetail } from './orders.queries';

function dateTime(iso: string) {
  return `${formatDate(iso)} · ${formatTime(iso)}`;
}

const TICKET_STATUS_META: Record<
  AdminOrderDtoTicketsItemStatus,
  { label: string; className: string }
> = {
  checked_in: {
    label: tKey('Checked in', 'admin'),
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  issued: {
    label: tKey('Not checked in', 'admin'),
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  cancelled: {
    label: tKey('Cancelled', 'admin'),
    className: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  },
};

const REFUND_SOURCE_LABELS: Record<AdminOrderDtoRefundsItemSource, string> = {
  cancellation: tKey('Cancellation refund', 'admin'),
  late_payment: tKey('Late payment refund', 'admin'),
};

const REFUND_STATUS_STYLES: Record<RefundStatus, { label: string; className: string }> = {
  awaiting_account: {
    label: tKey('Awaiting account', 'admin'),
    className: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  requested: {
    label: tKey('Requested', 'admin'),
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  processing: {
    label: tKey('Processing', 'admin'),
    className: 'border-indigo-500/30 bg-indigo-500/15 text-indigo-300',
  },
  succeeded: {
    label: tKey('Succeeded', 'admin'),
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  failed: {
    label: tKey('Failed', 'admin'),
    className: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  },
};

const TIMELINE_META: Record<
  AdminOrderDtoTimelineItemType,
  { label: string; icon: typeof ShoppingCartIcon }
> = {
  created: { label: tKey('Order created', 'admin'), icon: ShoppingCartIcon },
  confirmed: { label: tKey('Order confirmed', 'admin'), icon: CreditCardIcon },
  paid: { label: tKey('Payment completed', 'admin'), icon: CircleCheckIcon },
  cancelled: { label: tKey('Order cancelled', 'admin'), icon: XCircleIcon },
  concessions_collected: { label: tKey('Concessions collected', 'admin'), icon: PopcornIcon },
  ticket_checked_in: { label: tKey('Ticket checked in', 'admin'), icon: ScanLineIcon },
  refund_requested: { label: tKey('Refund requested', 'admin'), icon: RotateCcwIcon },
  refund_completed: { label: tKey('Refund completed', 'admin'), icon: CircleCheckIcon },
};

function resolveTimelineMeta(type: string): { label: string; icon: typeof ShoppingCartIcon } {
  if (type in TIMELINE_META) {
    return TIMELINE_META[type as AdminOrderDtoTimelineItemType];
  }
  const readable = type.replaceAll('_', ' ').trim();
  const label = readable
    ? readable[0].toUpperCase() + readable.slice(1)
    : tKey('Order event', 'admin');
  return { label, icon: ClockIcon };
}

function effectiveTicketStatus(
  ticket: AdminOrderDtoTicketsItem,
  orderStatus: AdminOrderDto['status'],
): AdminOrderDtoTicketsItemStatus {
  if (orderStatus === 'cancelled' || ticket.status === 'cancelled') return 'cancelled';
  if (ticket.status === 'checked_in' || ticket.checkedInAt) return 'checked_in';
  return 'issued';
}

function ItemsTable({ detail }: { detail: AdminOrderDto }) {
  const { t } = useTranslation('admin');
  const total = detail.items.reduce((sum, item) => sum + item.lineAmount, 0);
  return (
    <section
      aria-labelledby="order-items-heading"
      className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
    >
      <h2
        id="order-items-heading"
        className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
      >
        <TicketIcon className="size-4 text-primary" aria-hidden="true" />
        {t('Line items')}
      </h2>
      <div className="mt-3 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('Item')}</TableHead>
              <TableHead className="w-20 text-right">{t('Qty')}</TableHead>
              <TableHead className="w-28 text-right">{t('Unit price')}</TableHead>
              <TableHead className="w-28 text-right">{t('Amount')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {detail.items.map((item, i) => (
              <TableRow key={`${item.kind}-${item.label}-${i}`}>
                <TableCell>
                  <span className="font-medium">{item.label}</span>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {item.kind === 'seat' ? item.seatTypeCode : t('Concession')}
                  </span>
                </TableCell>
                <TableCell className="text-right">{item.quantity}</TableCell>
                <TableCell className="text-right">{formatCurrency(item.unitAmount)}</TableCell>
                <TableCell className="text-right font-medium">
                  {formatCurrency(item.lineAmount)}
                </TableCell>
              </TableRow>
            ))}
            <TableRow>
              <TableCell colSpan={3} className="text-right font-semibold">
                {t('Total')}
              </TableCell>
              <TableCell className="text-right font-bold">{formatCurrency(total)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function OrderDetailPage() {
  const { t } = useTranslation('admin');
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { user } = useSession();
  const missingCinema = user?.role === 'manager' && !user.cinemaId;
  const backSearch = (location.state as { listSearch?: string } | null)?.listSearch ?? '';

  const detailQuery = useAdminOrderDetail(id ?? '', !missingCinema);
  const detail = detailQuery.data?.data;

  if (missingCinema) {
    return (
      <Alert variant="warning">
        <AlertTitle>{t('No cinema assigned')}</AlertTitle>
        <AlertDescription>
          {t('Your account is not linked to a cinema — ask an administrator to assign one.')}
        </AlertDescription>
      </Alert>
    );
  }

  if (detailQuery.isPending) return <PageLoading />;

  if (detailQuery.isError || !detail) {
    const notFound = detailQuery.error instanceof ApiError && detailQuery.error.status === 404;
    return (
      <div className="space-y-4">
        <Alert variant={notFound ? 'warning' : 'error'}>
          <AlertTitle>{notFound ? t('Order not found') : t('Could not load the order')}</AlertTitle>
          <AlertDescription>
            {notFound
              ? t('It may have been removed, or it belongs to a different cinema.')
              : getErrorMessage(detailQuery.error)}
          </AlertDescription>
        </Alert>
        <div className="flex gap-2">
          {!notFound && (
            <Button variant="outline" onClick={() => void detailQuery.refetch()}>
              {t('Try again')}
            </Button>
          )}
          <Button variant="ghost" asChild>
            <Link to={`/admin/orders${backSearch}`}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              {t('Back to orders')}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const concessionsText = detail.concessionsCollectedAt
    ? detail.concessionsCollectedBy
      ? t('Collected {{time}} by {{name}}', {
          time: dateTime(detail.concessionsCollectedAt),
          name: detail.concessionsCollectedBy,
        })
      : t('Collected {{time}}', { time: dateTime(detail.concessionsCollectedAt) })
    : detail.concessionCount === 0
      ? t('No concessions')
      : t('Not collected');

  return (
    <div className="space-y-5">
      <div>
        <Button variant="ghost" size="sm" asChild className="-ml-2 mb-1">
          <Link to={`/admin/orders${backSearch}`}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to orders')}
          </Link>
        </Button>
        <h1 className="text-2xl font-extrabold tracking-tight">
          {t('Order')} <span className="font-mono">{detail.bookingCode}</span>
        </h1>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <OrderStatusBadge status={detail.status} />
          <span className="text-sm text-muted-foreground">
            {detail.customerName} · {detail.customerEmailMasked}
            {detail.isGuest && ` · ${t('Guest')}`}
          </span>
        </div>
      </div>

      <section
        aria-labelledby="order-screening-heading"
        className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
      >
        <h2
          id="order-screening-heading"
          className="text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          {t('Screening')}
        </h2>
        <p className="mt-2 text-lg font-bold text-foreground">{detail.movieTitle}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {detail.cinemaName} · {detail.roomName} · {dateTime(detail.startAt)}
        </p>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section
          aria-labelledby="order-payment-heading"
          className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
        >
          <h2
            id="order-payment-heading"
            className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
          >
            <CreditCardIcon className="size-4 text-primary" aria-hidden="true" />
            {t('Payment & timestamps')}
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('Total')}</dt>
              <dd className="font-semibold">{formatCurrency(detail.totalAmount)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('Booked at')}</dt>
              <dd className="font-medium">{dateTime(detail.createdAt)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('Paid at')}</dt>
              <dd className="font-medium">{detail.paidAt ? dateTime(detail.paidAt) : '—'}</dd>
            </div>
            {detail.cancelledAt ? (
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">{t('Cancelled at')}</dt>
                <dd className="font-medium">{dateTime(detail.cancelledAt)}</dd>
              </div>
            ) : null}
          </dl>
        </section>

        <section
          aria-labelledby="order-concessions-heading"
          className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
        >
          <h2
            id="order-concessions-heading"
            className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
          >
            <PopcornIcon className="size-4 text-primary" aria-hidden="true" />
            {t('Concessions')}
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('Items')}</dt>
              <dd className="font-medium">{detail.concessionCount}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{t('Collection')}</dt>
              <dd className="text-right font-medium">{concessionsText}</dd>
            </div>
          </dl>
        </section>
      </div>

      <ItemsTable detail={detail} />

      {detail.tickets.length > 0 && (
        <section
          aria-labelledby="order-tickets-heading"
          className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
        >
          <h2
            id="order-tickets-heading"
            className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
          >
            <TicketIcon className="size-4 text-primary" aria-hidden="true" />
            {t('Tickets')}
          </h2>
          <div className="mt-3 overflow-x-auto">
            <Table aria-label={t('Order tickets')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Seat')}</TableHead>
                  <TableHead>{t('Code')}</TableHead>
                  <TableHead>{t('Status')}</TableHead>
                  <TableHead className="w-44">{t('Checked in', { context: 'time' })}</TableHead>
                  <TableHead>{t('Checked in by')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.tickets.map((ticket) => {
                  const status = effectiveTicketStatus(ticket, detail.status);
                  const badge = TICKET_STATUS_META[status];
                  return (
                    <TableRow key={ticket.ticketId}>
                      <TableCell className="font-medium">{ticket.seatLabel}</TableCell>
                      <TableCell className="font-mono text-xs">
                        …{ticket.ticketCodeSuffix}
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
                            badge.className,
                          )}
                        >
                          {t(badge.label)}
                        </span>
                      </TableCell>
                      <TableCell>
                        {ticket.checkedInAt ? dateTime(ticket.checkedInAt) : '—'}
                      </TableCell>
                      <TableCell>{ticket.checkedInBy ?? '—'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      <section
        aria-labelledby="order-refunds-heading"
        className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
      >
        <h2
          id="order-refunds-heading"
          className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          <RotateCcwIcon className="size-4 text-primary" aria-hidden="true" />
          {t('Refunds')}
        </h2>
        {detail.refunds.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{t('No refunds for this order.')}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <Table aria-label={t('Order refunds')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Source')}</TableHead>
                  <TableHead>{t('Status')}</TableHead>
                  <TableHead className="text-right">{t('Amount')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {detail.refunds.map((refund) => {
                  const statusMeta = REFUND_STATUS_STYLES[refund.status] ?? {
                    label: refund.status.replaceAll('_', ' '),
                    className: 'border-white/10 bg-white/5 text-muted-foreground',
                  };
                  return (
                    <TableRow key={refund.refundId}>
                      <TableCell className="font-medium">
                        {t(
                          REFUND_SOURCE_LABELS[refund.source] ?? refund.source.replaceAll('_', ' '),
                        )}
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
                            statusMeta.className,
                          )}
                        >
                          {t(statusMeta.label)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-semibold">
                        {formatCurrency(refund.amount)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section
        aria-labelledby="order-activity-heading"
        className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
      >
        <h2
          id="order-activity-heading"
          className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          <ReceiptIcon className="size-4 text-primary" aria-hidden="true" />
          {t('Activity')}
        </h2>
        {detail.timeline.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">{t('No activity recorded yet.')}</p>
        ) : (
          <ul className="mt-3 space-y-3 text-sm" aria-label={t('Order activity')}>
            {detail.timeline.map((event, i) => {
              const { label, icon: Icon } = resolveTimelineMeta(event.type);
              return (
                <li key={`${event.type}-${event.at}-${i}`} className="flex items-start gap-3">
                  <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{t(label)}</p>
                    <p className="text-xs text-muted-foreground">
                      {dateTime(event.at)}
                      {event.by ? ` · ${event.by}` : ''}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
