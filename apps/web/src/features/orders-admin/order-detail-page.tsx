import {
  ArrowLeftIcon,
  CreditCardIcon,
  PackageCheckIcon,
  ReceiptIcon,
  TicketIcon,
} from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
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
import { useAllCinemas } from '@/features/pricing/pricing.queries';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { useMemo } from 'react';
import { OrderStatusBadge } from './order-status-badge';
import type { AdminOrderDetail } from './orders.fixture';
import { useAdminOrderDetail } from './orders.queries';

function dateTime(iso: string) {
  return `${formatDate(iso)} · ${formatTime(iso)}`;
}

function ItemsTable({ detail }: { detail: AdminOrderDetail }) {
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
        Line items
      </h2>
      <Table className="mt-3">
        <TableHeader>
          <TableRow>
            <TableHead>Item</TableHead>
            <TableHead className="w-20 text-right">Qty</TableHead>
            <TableHead className="w-28 text-right">Unit price</TableHead>
            <TableHead className="w-28 text-right">Amount</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {detail.items.map((item, i) => (
            <TableRow key={`${item.kind}-${item.label}-${i}`}>
              <TableCell>
                <span className="font-medium">{item.label}</span>
                <span className="ml-2 text-xs text-muted-foreground">
                  {item.kind === 'seat' ? item.seatTypeCode : 'Concession'}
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
              Total
            </TableCell>
            <TableCell className="text-right font-bold">{formatCurrency(total)}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </section>
  );
}

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { user } = useSession();
  const scopeCinemaId = user?.role === 'manager' ? (user.cinemaId ?? undefined) : undefined;
  const missingCinema = user?.role === 'manager' && !user.cinemaId;
  const backSearch = (location.state as { listSearch?: string } | null)?.listSearch ?? '';

  const cinemasQuery = useAllCinemas({}, !missingCinema);
  const fixtureCinemas = useMemo(
    () =>
      cinemasQuery.data?.length
        ? cinemasQuery.data.map((c) => ({ id: c.id, name: c.name }))
        : undefined,
    [cinemasQuery.data],
  );
  const detailQuery = useAdminOrderDetail(
    id ?? '',
    scopeCinemaId,
    !missingCinema && !cinemasQuery.isLoading,
    fixtureCinemas,
  );
  const detail = detailQuery.data;

  if (missingCinema) {
    return (
      <Alert variant="warning">
        <AlertTitle>No cinema assigned</AlertTitle>
        <AlertDescription>
          Your account is not linked to a cinema — ask an administrator to assign one.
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
          <AlertTitle>{notFound ? 'Order not found' : 'Could not load the order'}</AlertTitle>
          <AlertDescription>
            {notFound
              ? 'It may have been removed, or it belongs to a different cinema.'
              : getErrorMessage(detailQuery.error)}
          </AlertDescription>
        </Alert>
        <div className="flex gap-2">
          {!notFound && (
            <Button variant="outline" onClick={() => void detailQuery.refetch()}>
              Try again
            </Button>
          )}
          <Button variant="ghost" asChild>
            <Link to={`/admin/orders${backSearch}`}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              Back to orders
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const timeline: { label: string; at: string | null }[] = [
    { label: 'Created', at: detail.createdAt },
    { label: 'Paid', at: detail.paidAt },
    { label: 'Cancelled', at: detail.cancelledAt },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" asChild className="-ml-2 mb-1">
            <Link to={`/admin/orders${backSearch}`}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              Back to orders
            </Link>
          </Button>
          <h1 className="text-2xl font-extrabold tracking-tight">
            Order <span className="font-mono">{detail.bookingCode}</span>
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={detail.status} />
            <span className="text-sm text-muted-foreground">
              {detail.customerName} · {detail.customerEmailMasked}
              {detail.isGuest && ' · Guest'}
            </span>
          </div>
        </div>
        {/* Refunds ship with a later backend task; the control stays inert. */}
        <Button variant="outline" disabled title="Available once refunds are supported">
          Refund
        </Button>
      </div>

      <section
        aria-labelledby="order-screening-heading"
        className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
      >
        <h2
          id="order-screening-heading"
          className="text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          Screening
        </h2>
        <p className="mt-2 text-lg font-bold text-foreground">{detail.movieTitle}</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {detail.cinemaName} · {detail.roomName} · {dateTime(detail.showtimeStartAt)}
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
            Payment
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Status</dt>
              <dd className="font-medium capitalize">{detail.payment.status}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Provider</dt>
              <dd className="font-medium">{detail.payment.provider ?? '—'}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Paid at</dt>
              <dd className="font-medium">
                {detail.payment.paidAt ? dateTime(detail.payment.paidAt) : '—'}
              </dd>
            </div>
          </dl>
          {user?.role === 'admin' && (
            <Button asChild variant="link" className="mt-2 h-auto p-0 text-xs">
              <Link to={`/admin/payments/${detail.orderId}`}>View payment history</Link>
            </Button>
          )}
        </section>

        <section
          aria-labelledby="order-collection-heading"
          className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
        >
          <h2
            id="order-collection-heading"
            className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
          >
            <PackageCheckIcon className="size-4 text-primary" aria-hidden="true" />
            Collection
          </h2>
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Tickets</dt>
              <dd className="font-medium">
                {detail.ticketsCollectedAt ? dateTime(detail.ticketsCollectedAt) : 'Not collected'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Concessions</dt>
              <dd className="font-medium">
                {detail.concessionsCollectedAt
                  ? dateTime(detail.concessionsCollectedAt)
                  : 'Not collected'}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <ItemsTable detail={detail} />

      <section
        aria-labelledby="order-timeline-heading"
        className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
      >
        <h2
          id="order-timeline-heading"
          className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
        >
          <ReceiptIcon className="size-4 text-primary" aria-hidden="true" />
          Timeline
        </h2>
        <ul className="mt-3 space-y-1.5 text-sm">
          {timeline.map((entry) => (
            <li key={entry.label} className="flex justify-between">
              <span className="text-muted-foreground">{entry.label}</span>
              <span className="font-medium">{entry.at ? dateTime(entry.at) : '—'}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
