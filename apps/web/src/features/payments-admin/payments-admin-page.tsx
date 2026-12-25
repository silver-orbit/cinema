import type { ColumnDef } from '@tanstack/react-table';
import { RotateCwIcon, SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { DataTable } from '@/components/data-table/data-table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { OrderStatusBadge } from '@/features/orders-admin/order-status-badge';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';

import { AttemptStatusBadge, ReconciliationBadge, RefundBadge } from './payment-badges';
import type { PaymentCaseRow, PaymentCasesQuery } from './payments.fixture';
import {
  parsePaymentsParams,
  PAYMENTS_PAGE_SIZE,
  serializePaymentsParams,
  type PaymentsListParams,
} from './payments.search';
import { usePaymentCases } from './payments.queries';

const ALL = '__all__';
const STATUS_OPTIONS: { value: NonNullable<PaymentCasesQuery['status']>; label: string }[] = [
  { value: 'awaiting_payment', label: 'Awaiting payment' },
  { value: 'needs_review', label: 'Needs review' },
  { value: 'late_payment', label: 'Late payment' },
  { value: 'matched', label: 'Matched' },
  { value: 'refund_pending', label: 'Refund pending' },
  { value: 'refund_failed', label: 'Refund failed' },
  { value: 'refunded', label: 'Refunded' },
];

export function PaymentsAdminPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parsePaymentsParams(searchParams), [searchParams]);

  const casesQuery = usePaymentCases({ ...query, pageSize: PAYMENTS_PAGE_SIZE });

  const update = (patch: Partial<PaymentsListParams>) => {
    setSearchParams(serializePaymentsParams({ ...query, ...patch }));
  };

  const [searchInput, setSearchInput] = useState(query.q ?? '');
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      if (next !== (query.q ?? '')) update({ q: next || undefined, page: 1 });
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync only on the URL value
  }, [searchInput, query.q]);

  const hasFilters = !!(query.q || query.status);
  const clearFilters = () => {
    setSearchInput('');
    update({ q: undefined, status: undefined, page: 1 });
  };

  const columns = useMemo<ColumnDef<PaymentCaseRow>[]>(
    () => [
      {
        id: 'bookingCode',
        header: 'Booking code',
        cell: ({ row }) => (
          <Link
            to={`/admin/payments/${row.original.orderId}`}
            state={{ listSearch: location.search }}
            className="font-mono text-xs font-semibold text-primary hover:underline"
          >
            {row.original.bookingCode}
          </Link>
        ),
      },
      {
        id: 'cinema',
        header: 'Cinema',
        cell: ({ row }) => <span className="text-sm">{row.original.cinemaName}</span>,
      },
      {
        id: 'orderStatus',
        header: 'Order',
        cell: ({ row }) => <OrderStatusBadge status={row.original.orderStatus} />,
      },
      {
        id: 'attempts',
        header: 'Attempts',
        cell: ({ row }) => (
          <span className="text-sm">
            {row.original.attemptCount} ·{' '}
            <AttemptStatusBadge status={row.original.latestAttemptStatus} />
          </span>
        ),
      },
      {
        id: 'reconciliation',
        header: 'Reconciliation',
        cell: ({ row }) => <ReconciliationBadge state={row.original.reconciliation} />,
      },
      {
        id: 'refund',
        header: 'Refund',
        cell: ({ row }) => <RefundBadge status={row.original.refundStatus} />,
      },
      {
        id: 'amount',
        header: 'Amount',
        cell: ({ row }) => (
          <span className="text-sm font-semibold whitespace-nowrap">
            {formatCurrency(row.original.amount)}
          </span>
        ),
      },
      {
        id: 'updated',
        header: 'Updated',
        cell: ({ row }) => (
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {formatDate(row.original.updatedAt)} · {formatTime(row.original.updatedAt)}
          </span>
        ),
      },
    ],
    [location.search],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Payments</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Follow payment attempts, reconciliation and refunds.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => void casesQuery.refetch()}
          disabled={casesQuery.isFetching}
        >
          <RotateCwIcon className="size-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="payments-q" className="text-xs">
            Booking code
          </Label>
          <div className="relative">
            <SearchIcon
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="payments-q"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search booking code"
              className="w-56 pl-9"
            />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="payments-status" className="text-xs">
            Status
          </Label>
          <Select
            value={query.status ?? ALL}
            onValueChange={(v) =>
              update({
                status: v === ALL ? undefined : (v as PaymentCasesQuery['status']),
                page: 1,
              })
            }
          >
            <SelectTrigger id="payments-status" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              {STATUS_OPTIONS.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {hasFilters && (
          <Button variant="ghost" onClick={clearFilters} className="self-end">
            Clear filters
          </Button>
        )}
      </div>

      <DataTable
        label="Payments"
        columns={columns}
        data={casesQuery.data?.data}
        isLoading={casesQuery.isPending}
        error={casesQuery.isError && casesQuery.error}
        onRetry={() => void casesQuery.refetch()}
        emptyMessage={
          hasFilters ? 'No payment cases match the current filters' : 'No payment cases yet'
        }
        pageSize={PAYMENTS_PAGE_SIZE}
        rowCount={casesQuery.data?.meta.total}
        pagination={{ pageIndex: query.page - 1, pageSize: PAYMENTS_PAGE_SIZE }}
        onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
        getRowId={(row) => row.orderId}
      />
    </div>
  );
}
