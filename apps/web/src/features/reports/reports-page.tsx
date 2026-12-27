import type { ColumnDef } from '@tanstack/react-table';
import { FilmIcon, RotateCwIcon } from 'lucide-react';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import type {
  CinemaReportItemDto,
  ConcessionReportItemDto,
  MovieReportItemDto,
  ReportOverviewDayDto,
  ReportOverviewDto,
} from '@/api/generated/model';
import { DataTable } from '@/components/data-table/data-table';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { KpiCard } from '@/features/admin/filters/kpi-card';
import { useSession } from '@/features/auth/session';
import { useAllCinemas } from '@/features/pricing/pricing.queries';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate } from '@/lib/format';
import { HorizontalBarChart, type HorizontalBarItem } from './charts/horizontal-bar-chart';
import { TimeSeriesChart, type ChartPoint } from './charts/time-series-chart';
import { TimeSlotHeatmap } from './charts/time-slot-heatmap';
import {
  useAllMovies,
  useCinemaComparisonReport,
  useConcessionsReport,
  useMovieRankingsReport,
  useOverviewReport,
  useTimeSlotsReport,
} from './reports.queries';
import {
  DEFAULT_MOVIE_PAGE,
  MOVIE_REPORT_PAGE_SIZE,
  parseReportsParams,
  serializeReportsParams,
  type MovieReportSort,
  type ReportsQuery,
} from './reports.search';

const ALL = '__all__';
const CONCESSIONS_LIMIT = 10;

const INVALID_HINTS = {
  date: 'Enter both dates as YYYY-MM-DD.',
  order: 'The end date must not be before the start date.',
  range: 'Date range is limited to 31 days.',
} as const;

const MOVIE_SORT_LABELS: Record<MovieReportSort, string> = {
  revenue: 'Revenue',
  ticketsSold: 'Tickets sold',
  occupancyRate: 'Occupancy',
};

const percent = (rate: number | null) => (rate === null ? '—' : `${Math.round(rate * 100)}%`);

function formatChangeHint(current: number, previous: number | null | undefined): string {
  if (previous === null || previous === undefined) return 'No prior period data';
  if (previous === 0) {
    return current === 0 ? 'No change vs prior period' : 'Up from 0 in prior period';
  }
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return 'No change vs prior period';
  return `${pct > 0 ? '+' : ''}${pct}% vs prior period`;
}

function formatOccupancyHint(
  current: number | null,
  previous: number | null | undefined,
  hasPriorSummary: boolean,
): string {
  if (!hasPriorSummary || previous === null || previous === undefined) {
    return 'No prior period data';
  }
  if (current === null) return 'No seat capacity';
  const pts = Math.round((current - previous) * 100);
  if (pts === 0) return 'No change vs prior period';
  return `${pts > 0 ? '+' : ''}${pts} pts vs prior period`;
}

const chartPoints = (
  report: ReportOverviewDto | undefined,
  key: 'revenue' | 'ticketsSold' | 'occupancyRate',
): ChartPoint[] =>
  (Array.isArray(report?.byDay) ? report.byDay : []).map((d) => ({ date: d.date, value: d[key] }));

const dayColumns: ColumnDef<ReportOverviewDayDto>[] = [
  {
    id: 'date',
    header: 'Date',
    cell: ({ row }) => formatDate(row.original.date),
  },
  {
    id: 'revenue',
    header: 'Revenue',
    cell: ({ row }) =>
      row.original.revenue === null ? (
        <span className="text-muted-foreground">No screenings</span>
      ) : (
        <span className="font-medium">{formatCurrency(row.original.revenue)}</span>
      ),
  },
  {
    id: 'tickets',
    header: 'Tickets sold',
    cell: ({ row }) => row.original.ticketsSold ?? '—',
  },
  {
    id: 'occupancy',
    header: 'Occupancy',
    cell: ({ row }) => percent(row.original.occupancyRate),
  },
];

const movieColumns: ColumnDef<MovieReportItemDto>[] = [
  {
    id: 'movie',
    header: 'Movie',
    cell: ({ row }) => (
      <div className="flex items-center gap-2.5">
        {row.original.posterUrl ? (
          <img
            src={row.original.posterUrl}
            alt=""
            className="h-9 w-6 shrink-0 rounded object-cover"
            loading="lazy"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex h-9 w-6 shrink-0 items-center justify-center rounded bg-white/10 text-muted-foreground"
          >
            <FilmIcon className="size-3.5" />
          </div>
        )}
        <span className="font-medium">{row.original.movieTitle}</span>
      </div>
    ),
  },
  {
    id: 'showtimes',
    header: 'Showtimes',
    cell: ({ row }) => row.original.showtimeCount,
  },
  {
    id: 'revenue',
    header: 'Revenue',
    cell: ({ row }) => <span className="font-medium">{formatCurrency(row.original.revenue)}</span>,
  },
  {
    id: 'tickets',
    header: 'Tickets sold',
    cell: ({ row }) => row.original.ticketsSold,
  },
  {
    id: 'occupancy',
    header: 'Occupancy',
    cell: ({ row }) => percent(row.original.occupancyRate),
  },
];

const cinemaColumns: ColumnDef<CinemaReportItemDto>[] = [
  {
    id: 'cinema',
    header: 'Cinema',
    cell: ({ row }) => <span className="font-medium">{row.original.cinemaName}</span>,
  },
  {
    id: 'showtimes',
    header: 'Showtimes',
    cell: ({ row }) => row.original.showtimeCount,
  },
  {
    id: 'revenue',
    header: 'Revenue',
    cell: ({ row }) => <span className="font-medium">{formatCurrency(row.original.revenue)}</span>,
  },
  {
    id: 'tickets',
    header: 'Tickets sold',
    cell: ({ row }) => row.original.ticketsSold,
  },
  {
    id: 'occupancy',
    header: 'Occupancy',
    cell: ({ row }) => percent(row.original.occupancyRate),
  },
];

const concessionColumns: ColumnDef<ConcessionReportItemDto>[] = [
  {
    id: 'name',
    header: 'Item',
    cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
  },
  {
    id: 'quantity',
    header: 'Quantity',
    cell: ({ row }) => row.original.quantity,
  },
  {
    id: 'revenue',
    header: 'Revenue',
    cell: ({ row }) => <span className="font-medium">{formatCurrency(row.original.revenue)}</span>,
  },
];

type SectionErrorProps = {
  title: string;
  error: unknown;
  onRetry: () => void;
};

function SectionError({ title, error, onRetry }: SectionErrorProps) {
  return (
    <Alert variant="error">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-3">
        <span>{getErrorMessage(error)}</span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}

type BusyAreaProps = { busy: boolean; className?: string; children: ReactNode };

/** Dims figures that still belong to the previous filter while new ones load. */
function BusyArea({ busy, className, children }: BusyAreaProps) {
  return (
    <div aria-busy={busy || undefined} className={cn(busy && 'opacity-60', className)}>
      {children}
    </div>
  );
}

export function ReportsPage() {
  const { user } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = user?.role === 'admin';
  const lockedCinemaId = user?.role === 'manager' ? (user.cinemaId ?? undefined) : undefined;
  const missingCinema = user?.role === 'manager' && !user.cinemaId;

  const query = useMemo(
    () => parseReportsParams(searchParams, businessToday(), lockedCinemaId),
    [searchParams, lockedCinemaId],
  );
  const effectiveCinemaId = lockedCinemaId ?? query.cinemaId;

  const cinemasQuery = useAllCinemas({}, isAdmin && !missingCinema);
  const moviesQuery = useAllMovies(!missingCinema);
  const cinemas = useMemo(() => cinemasQuery.data ?? [], [cinemasQuery.data]);
  const movies = useMemo(() => moviesQuery.data ?? [], [moviesQuery.data]);

  const reportReady = !missingCinema && !query.invalid;
  const baseFilter = useMemo(
    () => ({
      from: query.from,
      to: query.to,
      cinemaId: isAdmin ? query.cinemaId : undefined,
      movieId: query.movieId,
    }),
    [query.from, query.to, isAdmin, query.cinemaId, query.movieId],
  );

  const overviewQuery = useOverviewReport(baseFilter, reportReady);
  const movieRankingsQuery = useMovieRankingsReport(
    {
      ...baseFilter,
      sort: query.movieSort,
      page: query.moviePage,
      limit: MOVIE_REPORT_PAGE_SIZE,
    },
    reportReady,
  );
  const cinemaComparisonQuery = useCinemaComparisonReport(baseFilter, reportReady && isAdmin);
  const timeSlotsQuery = useTimeSlotsReport(baseFilter, reportReady);
  const concessionsQuery = useConcessionsReport(
    { ...baseFilter, limit: CONCESSIONS_LIMIT },
    reportReady,
  );

  const isAnyFetching =
    overviewQuery.isFetching ||
    movieRankingsQuery.isFetching ||
    (isAdmin && cinemaComparisonQuery.isFetching) ||
    timeSlotsQuery.isFetching ||
    concessionsQuery.isFetching;

  const refetchAll = () => {
    if (!reportReady) return;
    void overviewQuery.refetch();
    void movieRankingsQuery.refetch();
    if (isAdmin) void cinemaComparisonQuery.refetch();
    void timeSlotsQuery.refetch();
    void concessionsQuery.refetch();
  };

  const update = (patch: Partial<ReportsQuery>) => {
    const resetsPage =
      'from' in patch ||
      'to' in patch ||
      'cinemaId' in patch ||
      'movieId' in patch ||
      'movieSort' in patch;
    const next: ReportsQuery = {
      ...query,
      ...patch,
      moviePage: patch.moviePage ?? (resetsPage ? DEFAULT_MOVIE_PAGE : query.moviePage),
    };
    setSearchParams(serializeReportsParams(next));
  };

  // Replace an out-of-range page (e.g. a direct ?moviePage=99 link) with the last valid one.
  const movieMeta = movieRankingsQuery.data?.meta;
  useEffect(() => {
    if (query.invalid || movieRankingsQuery.isPlaceholderData || !movieMeta) return;
    const lastPage = Math.max(DEFAULT_MOVIE_PAGE, movieMeta.totalPages);
    if (query.moviePage > lastPage) {
      setSearchParams(serializeReportsParams({ ...query, moviePage: lastPage }), { replace: true });
    }
  }, [query, movieMeta, movieRankingsQuery.isPlaceholderData, setSearchParams]);

  const overview = overviewQuery.data?.data;
  const summary = overview?.summary ?? null;
  const previousSummary = overview?.previous?.summary ?? null;
  const movieRows = Array.isArray(movieRankingsQuery.data?.data)
    ? movieRankingsQuery.data.data
    : undefined;
  const cinemaRows = Array.isArray(cinemaComparisonQuery.data?.data)
    ? cinemaComparisonQuery.data.data
    : undefined;
  const timeSlotRows = Array.isArray(timeSlotsQuery.data?.data)
    ? timeSlotsQuery.data.data
    : undefined;
  const concessionRows = Array.isArray(concessionsQuery.data?.data)
    ? concessionsQuery.data.data
    : undefined;

  const cinemaBars = useMemo<HorizontalBarItem[]>(
    () =>
      (cinemaRows ?? []).map((c) => ({
        id: c.cinemaId,
        label: c.cinemaName,
        value: c.revenue,
        meta: `${c.ticketsSold} tickets · ${percent(c.occupancyRate)} occupancy`,
      })),
    [cinemaRows],
  );

  const concessionBars = useMemo<HorizontalBarItem[]>(
    () =>
      (concessionRows ?? []).map((item) => ({
        id: item.concessionId,
        label: item.name,
        value: item.quantity,
        meta: formatCurrency(item.revenue),
      })),
    [concessionRows],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Revenue, ticket sales, occupancy and concessions by show date.
          </p>
        </div>
        <Button variant="outline" onClick={refetchAll} disabled={!reportReady || isAnyFetching}>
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
              idPrefix="reports"
              from={query.from}
              to={query.to}
              onChange={(next) => update(next)}
              invalidHint={query.invalid ? INVALID_HINTS[query.invalid] : null}
            />
            {isAdmin ? (
              <CinemaFilter
                id="reports-cinema"
                value={effectiveCinemaId}
                cinemas={cinemas}
                onChange={(cinemaId) => update({ cinemaId })}
              />
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="reports-movie" className="text-xs">
                Movie
              </Label>
              <Select
                value={query.movieId ?? ALL}
                onValueChange={(v) => update({ movieId: v === ALL ? undefined : v })}
              >
                <SelectTrigger id="reports-movie" className="w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All movies</SelectItem>
                  {movies.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {query.invalid ? (
            <Alert variant="warning">
              <AlertTitle>Invalid date range</AlertTitle>
              <AlertDescription>
                Adjust the start and end dates to view this report.
              </AlertDescription>
            </Alert>
          ) : (
            <div className="space-y-8">
              {/* Section 1: Overview KPIs + Daily Time-Series Charts (#273) */}
              <section aria-labelledby="report-overview-heading" className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="report-overview-heading" className="text-base font-semibold">
                    Overview
                  </h2>
                  {overview?.previous ? (
                    <BusyArea busy={overviewQuery.isFetching}>
                      <p className="text-xs text-muted-foreground">
                        Compared with {formatDate(overview.previous.from)} –{' '}
                        {formatDate(overview.previous.to)}
                      </p>
                    </BusyArea>
                  ) : null}
                </div>

                {overviewQuery.isError ? (
                  <SectionError
                    title="Could not load the overview report"
                    error={overviewQuery.error}
                    onRetry={() => void overviewQuery.refetch()}
                  />
                ) : (
                  <BusyArea busy={overviewQuery.isFetching} className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                      <KpiCard
                        className="sm:col-span-2"
                        label="Revenue"
                        isLoading={overviewQuery.isPending}
                        value={summary ? formatCurrency(summary.revenue) : 'No data'}
                        hint={
                          summary
                            ? formatChangeHint(summary.revenue, previousSummary?.revenue)
                            : undefined
                        }
                      />
                      <KpiCard
                        label="Tickets sold"
                        isLoading={overviewQuery.isPending}
                        value={summary ? String(summary.ticketsSold) : 'No data'}
                        hint={
                          summary
                            ? `${summary.seatsSold} seats · ${formatChangeHint(summary.ticketsSold, previousSummary?.ticketsSold)}`
                            : undefined
                        }
                      />
                      <KpiCard
                        label="Occupancy"
                        isLoading={overviewQuery.isPending}
                        value={summary ? percent(summary.occupancyRate) : 'No data'}
                        hint={
                          summary
                            ? formatOccupancyHint(
                                summary.occupancyRate,
                                previousSummary?.occupancyRate,
                                previousSummary !== null,
                              )
                            : undefined
                        }
                      />
                      <KpiCard
                        label="Paid orders"
                        isLoading={overviewQuery.isPending}
                        value={summary ? String(summary.paidOrders) : 'No data'}
                        hint={
                          summary
                            ? formatChangeHint(summary.paidOrders, previousSummary?.paidOrders)
                            : undefined
                        }
                      />
                      <KpiCard
                        label="Cancelled orders"
                        isLoading={overviewQuery.isPending}
                        value={summary ? String(summary.cancelledOrders) : 'No data'}
                        hint={
                          summary
                            ? `Retained ${formatCurrency(summary.retainedRevenue)}`
                            : undefined
                        }
                      />
                    </div>

                    {summary ? (
                      <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg border border-white/10 bg-surface/60 px-4 py-2.5 text-xs text-muted-foreground">
                        <span>
                          Tickets:{' '}
                          <strong className="font-medium text-foreground">
                            {formatCurrency(summary.ticketRevenue)}
                          </strong>
                        </span>
                        <span>
                          Concessions:{' '}
                          <strong className="font-medium text-foreground">
                            {formatCurrency(summary.concessionRevenue)}
                          </strong>
                        </span>
                        <span>
                          Retained (cancellation fee):{' '}
                          <strong className="font-medium text-foreground">
                            {formatCurrency(summary.retainedRevenue)}
                          </strong>
                        </span>
                      </div>
                    ) : null}

                    <div className="grid gap-4 lg:grid-cols-2">
                      <section
                        aria-labelledby="chart-revenue"
                        className="space-y-2 rounded-xl border border-white/10 bg-surface p-4 lg:col-span-2"
                      >
                        <h3 id="chart-revenue" className="text-sm font-semibold">
                          Revenue
                        </h3>
                        <TimeSeriesChart
                          label="Revenue"
                          variant="bar"
                          points={chartPoints(overview, 'revenue')}
                          formatValue={formatCurrency}
                        />
                      </section>
                      <section
                        aria-labelledby="chart-tickets"
                        className="space-y-2 rounded-xl border border-white/10 bg-surface p-4"
                      >
                        <h3 id="chart-tickets" className="text-sm font-semibold">
                          Tickets sold
                        </h3>
                        <TimeSeriesChart
                          label="Tickets sold"
                          variant="bar"
                          points={chartPoints(overview, 'ticketsSold')}
                          formatValue={(v) => String(Math.round(v))}
                        />
                      </section>
                      <section
                        aria-labelledby="chart-occupancy"
                        className="space-y-2 rounded-xl border border-white/10 bg-surface p-4"
                      >
                        <h3 id="chart-occupancy" className="text-sm font-semibold">
                          Occupancy
                        </h3>
                        <TimeSeriesChart
                          label="Occupancy"
                          variant="line"
                          points={chartPoints(overview, 'occupancyRate')}
                          formatValue={percent}
                          formatTick={(v) => `${Math.round(v * 100)}%`}
                        />
                      </section>
                    </div>

                    <section aria-labelledby="report-by-day" className="space-y-2">
                      <h3 id="report-by-day" className="text-sm font-semibold">
                        By day
                      </h3>
                      <DataTable
                        label="Revenue by day"
                        columns={dayColumns}
                        data={Array.isArray(overview?.byDay) ? overview.byDay : undefined}
                        isLoading={overviewQuery.isPending}
                        emptyMessage="No data in this period"
                        getRowId={(row) => row.date}
                      />
                    </section>
                  </BusyArea>
                )}
              </section>

              {/* Section 2: Movie Rankings (#274) */}
              <section aria-labelledby="report-by-movie" className="space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <h2 id="report-by-movie" className="text-base font-semibold">
                    Movie rankings
                  </h2>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="reports-movie-sort" className="text-xs text-muted-foreground">
                      Sort by
                    </Label>
                    <Select
                      value={query.movieSort}
                      onValueChange={(v) => update({ movieSort: v as MovieReportSort })}
                    >
                      <SelectTrigger id="reports-movie-sort" className="w-40">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {(Object.keys(MOVIE_SORT_LABELS) as MovieReportSort[]).map((key) => (
                          <SelectItem key={key} value={key}>
                            {MOVIE_SORT_LABELS[key]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {movieRankingsQuery.isError ? (
                  <SectionError
                    title="Could not load movie rankings"
                    error={movieRankingsQuery.error}
                    onRetry={() => void movieRankingsQuery.refetch()}
                  />
                ) : (
                  <BusyArea busy={movieRankingsQuery.isFetching}>
                    <DataTable
                      label="Movie rankings"
                      columns={movieColumns}
                      data={movieRows}
                      isLoading={movieRankingsQuery.isPending}
                      emptyMessage="No movies with screenings in this period"
                      pageSize={MOVIE_REPORT_PAGE_SIZE}
                      rowCount={movieRankingsQuery.data?.meta?.total ?? 0}
                      pagination={{
                        pageIndex: query.moviePage - 1,
                        pageSize: MOVIE_REPORT_PAGE_SIZE,
                      }}
                      onPaginationChange={(next) => update({ moviePage: next.pageIndex + 1 })}
                      getRowId={(row) => row.movieId}
                    />
                  </BusyArea>
                )}
              </section>

              {/* Section 3: Cinema Comparison (#274) — Admin only */}
              {isAdmin ? (
                <section aria-labelledby="report-by-cinema" className="min-w-0 space-y-3">
                  <h2 id="report-by-cinema" className="text-base font-semibold">
                    Cinema comparison
                  </h2>
                  {cinemaComparisonQuery.isError ? (
                    <SectionError
                      title="Could not load cinema comparison"
                      error={cinemaComparisonQuery.error}
                      onRetry={() => void cinemaComparisonQuery.refetch()}
                    />
                  ) : (
                    <BusyArea
                      busy={cinemaComparisonQuery.isFetching}
                      className="grid gap-4 lg:grid-cols-5"
                    >
                      <div className="min-w-0 lg:col-span-2">
                        <HorizontalBarChart
                          label="Cinema comparison"
                          items={cinemaBars}
                          formatValue={formatCurrency}
                          isLoading={cinemaComparisonQuery.isPending}
                          emptyMessage="No cinema data in this period"
                        />
                      </div>
                      <div className="min-w-0 lg:col-span-3">
                        <DataTable
                          label="Cinema comparison table"
                          columns={cinemaColumns}
                          data={cinemaRows}
                          isLoading={cinemaComparisonQuery.isPending}
                          emptyMessage="No cinema data in this period"
                          getRowId={(row) => row.cinemaId}
                        />
                      </div>
                    </BusyArea>
                  )}
                </section>
              ) : null}

              {/* Section 4: Occupancy by Time Slot (#274) */}
              <section aria-labelledby="report-time-slots" className="min-w-0 space-y-3">
                <h2 id="report-time-slots" className="text-base font-semibold">
                  Occupancy by time slot
                </h2>
                {timeSlotsQuery.isError ? (
                  <SectionError
                    title="Could not load time-slot occupancy"
                    error={timeSlotsQuery.error}
                    onRetry={() => void timeSlotsQuery.refetch()}
                  />
                ) : (
                  <BusyArea busy={timeSlotsQuery.isFetching}>
                    <TimeSlotHeatmap items={timeSlotRows} isLoading={timeSlotsQuery.isPending} />
                  </BusyArea>
                )}
              </section>

              {/* Section 5: Top Concessions (#274) */}
              <section aria-labelledby="report-concessions" className="min-w-0 space-y-3">
                <h2 id="report-concessions" className="text-base font-semibold">
                  Top concessions
                </h2>
                {concessionsQuery.isError ? (
                  <SectionError
                    title="Could not load concessions report"
                    error={concessionsQuery.error}
                    onRetry={() => void concessionsQuery.refetch()}
                  />
                ) : (
                  <BusyArea
                    busy={concessionsQuery.isFetching}
                    className="grid gap-4 lg:grid-cols-2"
                  >
                    <div className="min-w-0">
                      <HorizontalBarChart
                        label="Top concessions"
                        items={concessionBars}
                        formatValue={(quantity) => `${quantity} sold`}
                        isLoading={concessionsQuery.isPending}
                        emptyMessage="No concession sales in this period"
                      />
                    </div>
                    <div className="min-w-0">
                      <DataTable
                        label="Top concessions table"
                        columns={concessionColumns}
                        data={concessionRows}
                        isLoading={concessionsQuery.isPending}
                        emptyMessage="No concession sales in this period"
                        getRowId={(row) => row.concessionId}
                      />
                    </div>
                  </BusyArea>
                )}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
