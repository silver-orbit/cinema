import type { ColumnDef } from '@tanstack/react-table';
import { RotateCwIcon, SearchIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ListAdminOrdersStatus, type AdminOrderRowDto } from '@/api/generated/model';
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
import { tKey } from '@/i18n';
import { formatCurrency, formatDate, formatTime } from '@/lib/format';
import { OrderStatusBadge } from './order-status-badge';
import { useAdminOrders } from './orders.queries';
import {
  DEFAULT_ORDER_SORT,
  defaultRange,
  ORDERS_PAGE_SIZE,
  parseOrdersParams,
  serializeOrdersParams,
  type OrderSort,
  type OrdersListQuery,
} from './orders.search';

const ALL = '__all__';

const STATUS_OPTIONS: readonly { value: ListAdminOrdersStatus; label: string }[] = [
  { value: ListAdminOrdersStatus.pending, label: tKey('Pending', 'admin') },
  { value: ListAdminOrdersStatus.pending_payment, label: tKey('Awaiting payment', 'admin') },
  { value: ListAdminOrdersStatus.paid, label: tKey('Paid', 'admin') },
  { value: ListAdminOrdersStatus.expired, label: tKey('Expired', 'admin') },
  { value: ListAdminOrdersStatus.cancelled, label: tKey('Cancelled', 'admin') },
];

const SORT_LABELS: Record<OrderSort, string> = {
  createdAt: tKey('Newest first', 'admin'),
  totalAmount: tKey('Highest total', 'admin'),
};

const INVALID_HINTS = {
  date: tKey('Enter both dates as YYYY-MM-DD.', 'admin'),
  order: tKey('The end date must not be before the start date.', 'admin'),
  range: tKey('Date range is limited to 31 days.', 'admin'),
} as const;

export function OrdersAdminPage() {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = user?.role === 'admin';
  const lockedCinemaId = user?.role === 'manager' ? (user.cinemaId ?? undefined) : undefined;
  const missingCinema = user?.role === 'manager' && !user.cinemaId;

  const query = useMemo(
    () => parseOrdersParams(searchParams, businessToday(), lockedCinemaId),
    [searchParams, lockedCinemaId],
  );
  const effectiveCinemaId = lockedCinemaId ?? query.cinemaId;

  // Search keyword may contain customer names (PII), so keep it in state — never in the URL.
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQ) return;
    const timer = setTimeout(() => {
      setDebouncedQ(trimmed);
      setSearchParams((prev) => {
        const current = parseOrdersParams(prev, businessToday(), lockedCinemaId);
        if (current.page === 1) return prev;
        return serializeOrdersParams({ ...current, page: 1 });
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, debouncedQ, lockedCinemaId, setSearchParams]);

  const cinemasQuery = useAllCinemas({}, isAdmin && !missingCinema);
  const cinemas = useMemo(() => cinemasQuery.data ?? [], [cinemasQuery.data]);

  const ordersReady = !missingCinema && !query.invalid;
  const ordersQuery = useAdminOrders(
    {
      cinemaId: isAdmin ? query.cinemaId : undefined,
      status: query.status,
      from: query.from,
      to: query.to,
      q: debouncedQ || undefined,
      sort: query.sort,
      page: query.page,
      limit: ORDERS_PAGE_SIZE,
    },
    ordersReady,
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

  const defaults = defaultRange(businessToday());
  const hasDateFilter = query.from !== defaults.from || query.to !== defaults.to;
  const hasNonDateFilters = !!(
    query.status ||
    debouncedQ ||
    query.cinemaId ||
    query.sort !== DEFAULT_ORDER_SORT
  );
  const hasFilters = hasNonDateFilters || hasDateFilter;
  const clearFilters = () => {
    setSearchInput('');
    setDebouncedQ('');
    update({
      ...defaults,
      status: undefined,
      cinemaId: undefined,
      sort: DEFAULT_ORDER_SORT,
      page: 1,
    });
  };

  const columns = useMemo<ColumnDef<AdminOrderRowDto>[]>(
    () => [
      {
        id: 'bookingCode',
        header: t('Booking code'),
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
        header: t('Customer'),
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">
              {row.original.customerName}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {row.original.customerEmailMasked}
              {row.original.isGuest && (
                <span className="ml-1.5 rounded border border-border px-1 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
                  {t('Guest')}
                </span>
              )}
            </p>
          </div>
        ),
      },
      {
        id: 'movie',
        header: t('Movie / Cinema'),
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate text-sm text-foreground">{row.original.movieTitle}</p>
            <p className="truncate text-xs text-muted-foreground">{row.original.cinemaName}</p>
          </div>
        ),
      },
      {
        id: 'showtime',
        header: t('Showtime'),
        cell: ({ row }) => (
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {formatDate(row.original.startAt)} · {formatTime(row.original.startAt)}
          </span>
        ),
      },
      {
        id: 'seats',
        header: t('Seats'),
        cell: ({ row }) => <span className="text-sm">{row.original.seatCount}</span>,
      },
      {
        id: 'total',
        header: t('Total'),
        cell: ({ row }) => (
          <span className="text-sm font-semibold whitespace-nowrap">
            {formatCurrency(row.original.totalAmount)}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('Status'),
        cell: ({ row }) => <OrderStatusBadge status={row.original.status} />,
      },
      {
        id: 'created',
        header: t('Booked'),
        cell: ({ row }) => (
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {formatDate(row.original.createdAt)} · {formatTime(row.original.createdAt)}
          </span>
        ),
      },
    ],
    [location.search, t],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{t('Orders')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Browse bookings by booking date, payment status, check-ins and refunds.')}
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
          {t('Refresh')}
        </Button>
      </div>

      {missingCinema ? (
        <Alert variant="warning">
          <AlertTitle>{t('No cinema assigned')}</AlertTitle>
          <AlertDescription>
            {t('Your account is not linked to a cinema — ask an administrator to assign one.')}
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
              invalidHint={query.invalid ? t(INVALID_HINTS[query.invalid]) : null}
            />
            {isAdmin ? (
              <CinemaFilter
                id="orders-cinema"
                value={effectiveCinemaId}
                cinemas={cinemas}
                onChange={(cinemaId) => update({ cinemaId, page: 1 })}
              />
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="orders-status" className="text-xs">
                {t('Status')}
              </Label>
              <Select
                value={query.status ?? ALL}
                onValueChange={(v) =>
                  update({ status: v === ALL ? undefined : (v as ListAdminOrdersStatus), page: 1 })
                }
              >
                <SelectTrigger id="orders-status" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('All statuses')}</SelectItem>
                  {STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {t(s.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="orders-sort" className="text-xs">
                {t('Sort by')}
              </Label>
              <Select
                value={query.sort}
                onValueChange={(v) => update({ sort: v as OrderSort, page: 1 })}
              >
                <SelectTrigger id="orders-sort" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SORT_LABELS) as OrderSort[]).map((key) => (
                    <SelectItem key={key} value={key}>
                      {t(SORT_LABELS[key])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="orders-q" className="text-xs">
                {t('Booking code or customer')}
              </Label>
              <div className="relative">
                <SearchIcon
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="orders-q"
                  type="search"
                  maxLength={100}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t('Search booking code or customer')}
                  className="w-60 pl-9"
                />
              </div>
            </div>
            {hasFilters && (
              <Button variant="ghost" onClick={clearFilters} className="self-end">
                {t('Clear filters')}
              </Button>
            )}
          </div>

          {query.invalid ? (
            <Alert variant="warning">
              <AlertTitle>{t('Invalid date range')}</AlertTitle>
              <AlertDescription>
                {t('Adjust the start and end dates to view orders.')}
              </AlertDescription>
            </Alert>
          ) : (
            <DataTable
              label={t('Orders')}
              columns={columns}
              data={ordersQuery.data?.data}
              isLoading={ordersQuery.isPending}
              error={ordersQuery.isError && ordersQuery.error}
              onRetry={() => void ordersQuery.refetch()}
              emptyMessage={
                hasNonDateFilters
                  ? t('No orders match the current filters')
                  : t('No orders in this period')
              }
              pageSize={ORDERS_PAGE_SIZE}
              rowCount={ordersQuery.data?.meta.total}
              pagination={{ pageIndex: query.page - 1, pageSize: ORDERS_PAGE_SIZE }}
              onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
              getRowId={(row) => row.orderId}
            />
          )}
        </>
      )}
    </div>
  );
}
