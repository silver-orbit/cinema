import { ArrowLeftIcon, OctagonAlertIcon, ReceiptTextIcon } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { OrderStatusBadge } from '@/features/orders-admin/order-status-badge';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';

import { AttemptStatusBadge, ReconciliationBadge, RefundBadge } from './payment-badges';
import type { PaymentCaseDetail } from './payments.fixture';
import { usePaymentCase } from './payments.queries';

function dateTime(iso: string) {
  return `${formatDate(iso)} · ${formatTime(iso)}`;
}

function Section({
  id,
  title,
  icon,
  children,
}: {
  id: string;
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="rounded-xl border border-white/10 bg-surface p-4 sm:p-5"
    >
      <h2
        id={id}
        className="flex items-center gap-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
      >
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

function AttemptsTable({ detail }: { detail: PaymentCaseDetail }) {
  return (
    <Table className="mt-3">
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">#</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Provider</TableHead>
          <TableHead>Reference</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead>Created</TableHead>
          <TableHead>Paid</TableHead>
          <TableHead>Expired</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {detail.attempts.map((a, i) => (
          <TableRow key={a.paymentId}>
            <TableCell className="text-muted-foreground">{i + 1}</TableCell>
            <TableCell>
              <AttemptStatusBadge status={a.status} />
              {a.lateByMinutes !== null && (
                <p className="mt-1 text-xs font-medium text-amber-300">
                  Late · paid {a.lateByMinutes} min{' '}
                  {detail.orderStatus === 'cancelled'
                    ? 'after the order was cancelled'
                    : 'after the order expired'}
                </p>
              )}
            </TableCell>
            <TableCell>{a.provider}</TableCell>
            <TableCell className="font-mono text-xs">…{a.providerRefSuffix}</TableCell>
            <TableCell className="text-right font-semibold whitespace-nowrap">
              {formatCurrency(a.amount)}
            </TableCell>
            <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
              {dateTime(a.createdAt)}
            </TableCell>
            <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
              {a.paidAt ? dateTime(a.paidAt) : '—'}
            </TableCell>
            <TableCell className="text-xs whitespace-nowrap text-muted-foreground">
              {a.expiredAt ? dateTime(a.expiredAt) : '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function PaymentDetailPage() {
  const { orderId = '' } = useParams();
  const location = useLocation();
  const listSearch = (location.state as { listSearch?: string } | null)?.listSearch ?? '';
  const caseQuery = usePaymentCase(orderId);
  const detail = caseQuery.data;

  if (caseQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (caseQuery.isError) {
    const err = caseQuery.error;
    if (err instanceof ApiError && err.status === 404) {
      return (
        <div className="max-w-lg rounded-2xl border border-border bg-card p-6">
          <h1 className="text-lg font-semibold">Payment case not found</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            There is no payment activity for this order, or it does not exist.
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to={`/admin/payments${listSearch}`}>Back to payments</Link>
          </Button>
        </div>
      );
    }
    return (
      <Alert variant="error">
        <AlertTitle>Could not load the payment case</AlertTitle>
        <AlertDescription className="flex items-center gap-3">
          Please try again.
          <Button variant="outline" size="sm" onClick={() => void caseQuery.refetch()}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  if (!detail) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Button asChild variant="ghost" size="sm" className="-ml-2.5 mb-1">
            <Link to={`/admin/payments${listSearch}`}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              Back to payments
            </Link>
          </Button>
          <h1 className="text-2xl font-extrabold tracking-tight">
            Payment <span className="font-mono">{detail.bookingCode}</span>
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <OrderStatusBadge status={detail.orderStatus} />
            <ReconciliationBadge state={detail.reconciliation} />
            <RefundBadge status={detail.refundStatus} />
            <span className="text-sm text-muted-foreground">
              {detail.cinemaName} · {formatCurrency(detail.amount)}
            </span>
          </div>
        </div>
        <Button asChild variant="outline">
          <Link to={`/admin/orders/${detail.orderId}`}>
            <ReceiptTextIcon className="size-4" aria-hidden="true" />
            View order
          </Link>
        </Button>
      </div>

      {detail.reviewReasons.length > 0 && (
        <Alert variant="error">
          <OctagonAlertIcon aria-hidden="true" />
          <AlertTitle>Needs review</AlertTitle>
          <AlertDescription>
            <ul className="list-inside list-disc">
              {detail.reviewReasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <Section id="payment-attempts-heading" title="Payment attempts">
        <AttemptsTable detail={detail} />
      </Section>

      <Section id="payment-refund-heading" title="Refund">
        {detail.refund ? (
          <dl className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Status</dt>
              <dd>
                <RefundBadge status={detail.refund.status} />
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Amount</dt>
              <dd className="font-medium">{formatCurrency(detail.refund.amount)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Requested</dt>
              <dd className="font-medium">{dateTime(detail.refund.requestedAt)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Completed</dt>
              <dd className="font-medium">
                {detail.refund.completedAt ? dateTime(detail.refund.completedAt) : '—'}
              </dd>
            </div>
            {detail.refund.failureReason && (
              <div className="rounded-md border border-red-500/30 bg-red-500/10 p-2.5 text-red-300">
                {detail.refund.failureReason}
              </div>
            )}
          </dl>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No refund</p>
        )}
      </Section>

      <Section id="payment-events-heading" title="Timeline">
        <ol className="mt-3 space-y-2">
          {detail.events.map((e, i) => (
            <li key={i} className="flex gap-3 text-sm">
              <span className="w-40 shrink-0 whitespace-nowrap text-muted-foreground">
                {dateTime(e.at)}
              </span>
              <span>{e.summary}</span>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
