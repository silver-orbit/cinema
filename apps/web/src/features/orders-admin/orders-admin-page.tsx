import type { ColumnDef } from '@tanstack/react-table';
import { RotateCwIcon, SearchIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { DataTable } from '@/components/data-table/data-table';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { CinemaFilter } from '@/features/admin/filters/cinema-filter';
import { DateRangeFilter } from '@/features/admin/filters/date-range-filter';
import { useSession } from '@/features/auth/session';
import { useAllCinemas } from '@/features/pricing/pricing.queries';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { OrderStatusBadge } from './order-status-badge';
import type { AdminOrderRow, AdminOrderStatus } from './orders.fixture';
import {
  defaultRange,
  ORDERS_PAGE_SIZE,
  parseOrdersParams,
  serializeOrdersParams,
  type OrdersListQuery,
} from './orders.search';
import { useAdminOrders } from './orders.queries';

const ALL = '__all__';
const STATUS_OPTIONS: { value: AdminOrderStatus; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'pending_payment', label: 'Awaiting payment' },
  { value: 'paid', label: 'Paid' },
  { value: 'expired', label: 'Expired' },
  { value: 'cancelled', label: 'Cancelled' },
];

const CLAMP_HINTS = {
  order: 'End date was before the start date — adjusted to a single day.',
  range: 'Date range is limited to 31 days — the end date was adjusted.',
} as const;

export function OrdersAdminPage() {
  const { user } = useSession();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const lockedCinemaId = user?.role === 'manager' ? (user.cinemaId ?? undefined) : undefined;
  const missingCinema = user?.role === 'manager' && !user.cinemaId;

  const query = useMemo(
    () => parseOrdersParams(searchParams, businessToday(), lockedCinemaId),
    [searchParams, lockedCinemaId],
  );
  const effectiveCinemaId = lockedCinemaId ?? query.cinemaId;

  const cinemasQuery = useAllCinemas({}, !missingCinema);
  const cinemas = useMemo(() => cinemasQuery.data ?? [], [cinemasQuery.data]);
  const fixtureCinemas = useMemo(
    () => (cinemas.length > 0 ? cinemas.map((c) => ({ id: c.id, name: c.name })) : undefined),
    [cinemas],
  );

  // Wait for cinema refs on initial load so orders match the API cinema IDs (including managers).
  const ordersReady = !missingCinema && !cinemasQuery.isLoading;
  const ordersQuery = useAdminOrders(
    {
      cinemaId: effectiveCinemaId,
      status: query.status,
      from: query.from,
      to: query.to,
      q: query.q,
      page: query.page,
      pageSize: ORDERS_PAGE_SIZE,
    },
    ordersReady,
    fixtureCinemas,
  );

  const update = useCallback(
    (patch: Partial<OrdersListQuery>) => {
      setSearchParams((prev) => {
        const current = parseOrdersParams(prev, businessToday(), lockedCinemaId);
        return serializeOrdersParams({ ...current, ...patch });
      });
    },
    [setSearchParams, lockedCinemaId],
  );

  const [searchInput, setSearchInput] = useState(query.q ?? '');
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      setSearchParams((prev) => {
        const current = parseOrdersParams(prev, businessToday(), lockedCinemaId);
        if (next === (current.q ?? '')) return prev;
        return serializeOrdersParams({ ...current, q: next || undefined, page: 1 });
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput, lockedCinemaId, setSearchParams]);

  const [lastQ, setLastQ] = useState(query.q ?? '');
  if ((query.q ?? '') !== lastQ) {
    setLastQ(query.q ?? '');
    if (searchInput.trim() !== (query.q ?? '')) setSearchInput(query.q ?? '');
  }

  const defaults = defaultRange(businessToday());
  const hasDateFilter = query.from !== defaults.from || query.to !== defaults.to;
  const hasNonDateFilters = !!(query.status || query.q || query.cinemaId);
  const hasFilters = hasNonDateFilters || hasDateFilter;
  const clearFilters = () => {
    setSearchInput('');
    update({ ...defaults, status: undefined, q: undefined, cinemaId: undefined, page: 1 });
  };

  const columns = useMemo<ColumnDef<AdminOrderRow>[]>(
    () => [
      {
        id: 'bookingCode',
        header: 'Booking code',
        cell: ({ row }) => (
          <Link
            to={`/admin/orders/${row.original.orderId}`}
            state={{ listSearch: location.search }}
            className="font-mono text-xs font-semibold text-primary hover:underline"
          >
            {row.original.bookingCode}
          </Link>
        ),
      },
      {
        id: 'customer',
        header: 'Customer',
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">
              {row.original.customerName}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {row.original.customerEmailMasked}
              {row.original.isGuest && (
                <span className="ml-1.5 rounded border border-border px-1 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
                  Guest
                </span>
              )}
            </p>
          </div>
        ),
      },
      {
        id: 'movie',
        header: 'Movie / Cinema',
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate text-sm text-foreground">{row.original.movieTitle}</p>
            <p className="truncate text-xs text-muted-foreground">{row.original.cinemaName}</p>
          </div>
        ),
      },
      {
        id: 'showtime',
        header: 'Showtime',
        cell: ({ row }) => (
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {formatDate(row.original.showtimeStartAt)} · {formatTime(row.original.showtimeStartAt)}
          </span>
        ),
      },
      {
        id: 'seats',
        header: 'Seats',
        cell: ({ row }) => <span className="text-sm">{row.original.seatCount}</span>,
      },
      {
        id: 'total',
        header: 'Total',
        cell: ({ row }) => (
          <span className="text-sm font-semibold whitespace-nowrap">
            {formatCurrency(row.original.totalAmount)}
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row }) => <OrderStatusBadge status={row.original.status} />,
      },
      {
        id: 'created',
        header: 'Created',
        cell: ({ row }) => (
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {formatDate(row.original.createdAt)} · {formatTime(row.original.createdAt)}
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
          <h1 className="text-2xl font-extrabold tracking-tight">Orders</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse bookings, payment status and collection state.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            if (ordersReady) void ordersQuery.refetch();
          }}
          disabled={!ordersReady || ordersQuery.isFetching}
        >
          <RotateCwIcon className="size-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {missingCinema ? (
        <Alert variant="warning">
          <AlertTitle>No cinema assigned</AlertTitle>
          <AlertDescription>
            Your account is not linked to a cinema — ask an administrator to assign one.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <DateRangeFilter
              idPrefix="orders"
              from={query.from}
              to={query.to}
              onChange={(next) => update({ ...next, page: 1 })}
              clampedHint={query.clamped ? CLAMP_HINTS[query.clamped] : null}
            />
            <CinemaFilter
              id="orders-cinema"
              value={effectiveCinemaId}
              cinemas={cinemas}
              locked={!!lockedCinemaId}
              onChange={(cinemaId) => update({ cinemaId, page: 1 })}
            />
            <div className="grid gap-1.5">
              <Label htmlFor="orders-status" className="text-xs">
                Status
              </Label>
              <Select
                value={query.status ?? ALL}
                onValueChange={(v) =>
                  update({ status: v === ALL ? undefined : (v as AdminOrderStatus), page: 1 })
                }
              >
                <SelectTrigger id="orders-status" className="w-44">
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
            <div className="grid gap-1.5">
              <Label htmlFor="orders-q" className="text-xs">
                Booking code
              </Label>
              <div className="relative">
                <SearchIcon
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="orders-q"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search booking code"
                  className="w-56 pl-9"
                />
              </div>
            </div>
            {hasFilters && (
              <Button variant="ghost" onClick={clearFilters} className="self-end">
                Clear filters
              </Button>
            )}
          </div>

          <DataTable
            label="Orders"
            columns={columns}
            data={ordersQuery.data?.data}
            isLoading={ordersQuery.isPending}
            error={ordersQuery.isError && ordersQuery.error}
            onRetry={() => void ordersQuery.refetch()}
            emptyMessage={
              hasNonDateFilters ? 'No orders match the current filters' : 'No orders in this period'
            }
            pageSize={ORDERS_PAGE_SIZE}
            rowCount={ordersQuery.data?.meta.total}
            pagination={{ pageIndex: query.page - 1, pageSize: ORDERS_PAGE_SIZE }}
            onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
            getRowId={(row) => row.orderId}
          />
        </>
      )}
    </div>
  );
}
