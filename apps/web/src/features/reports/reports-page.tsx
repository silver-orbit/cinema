import type { ColumnDef } from '@tanstack/react-table';
import type { TFunction } from 'i18next';
import { FilmIcon, RotateCwIcon } from 'lucide-react';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
import { tKey } from '@/i18n';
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
  date: tKey('Enter both dates as YYYY-MM-DD.', 'admin'),
  order: tKey('The end date must not be before the start date.', 'admin'),
  range: tKey('Date range is limited to 31 days.', 'admin'),
} as const;

const MOVIE_SORT_LABELS: Record<MovieReportSort, string> = {
  revenue: tKey('Revenue', 'admin'),
  ticketsSold: tKey('Tickets sold', 'admin'),
  occupancyRate: tKey('Occupancy', 'admin'),
};

const percent = (rate: number | null) => (rate === null ? '—' : `${Math.round(rate * 100)}%`);
const withSign = (value: number) => (value > 0 ? `+${value}` : String(value));

function formatChangeHint(
  t: TFunction<'admin'>,
  current: number,
  previous: number | null | undefined,
): string {
  if (previous === null || previous === undefined) return t('No prior period data');
  if (previous === 0) {
    return current === 0 ? t('No change vs prior period') : t('Up from 0 in prior period');
  }
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return t('No change vs prior period');
  return t('{{change}}% vs prior period', { change: withSign(pct) });
}

function formatOccupancyHint(
  t: TFunction<'admin'>,
  current: number | null,
  previous: number | null | undefined,
  hasPriorSummary: boolean,
): string {
  if (!hasPriorSummary || previous === null || previous === undefined) {
    return t('No prior period data');
  }
  if (current === null) return t('No seat capacity');
  const pts = Math.round((current - previous) * 100);
  if (pts === 0) return t('No change vs prior period');
  return t('{{change}} pts vs prior period', { change: withSign(pts) });
}

const chartPoints = (
  report: ReportOverviewDto | undefined,
  key: 'revenue' | 'ticketsSold' | 'occupancyRate',
): ChartPoint[] =>
  (Array.isArray(report?.byDay) ? report.byDay : []).map((d) => ({ date: d.date, value: d[key] }));

const getDayColumns = (t: TFunction<'admin'>): ColumnDef<ReportOverviewDayDto>[] => [
  {
    id: 'date',
    header: t('Date'),
    cell: ({ row }) => formatDate(row.original.date),
  },
  {
    id: 'revenue',
    header: t('Revenue'),
    cell: ({ row }) =>
      row.original.revenue === null ? (
        <span className="text-muted-foreground">{t('No screenings')}</span>
      ) : (
        <span className="font-medium">{formatCurrency(row.original.revenue)}</span>
      ),
  },
  {
    id: 'tickets',
    header: t('Tickets sold'),
    cell: ({ row }) => row.original.ticketsSold ?? '—',
  },
  {
    id: 'occupancy',
    header: t('Occupancy'),
    cell: ({ row }) => percent(row.original.occupancyRate),
  },
];

const getMovieColumns = (t: TFunction<'admin'>): ColumnDef<MovieReportItemDto>[] => [
  {
    id: 'movie',
    header: t('Movie'),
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
    header: t('Showtimes'),
    cell: ({ row }) => row.original.showtimeCount,
  },
  {
    id: 'revenue',
    header: t('Revenue'),
    cell: ({ row }) => <span className="font-medium">{formatCurrency(row.original.revenue)}</span>,
  },
  {
    id: 'tickets',
    header: t('Tickets sold'),
    cell: ({ row }) => row.original.ticketsSold,
  },
  {
    id: 'occupancy',
    header: t('Occupancy'),
    cell: ({ row }) => percent(row.original.occupancyRate),
  },
];

const getCinemaColumns = (t: TFunction<'admin'>): ColumnDef<CinemaReportItemDto>[] => [
  {
    id: 'cinema',
    header: t('Cinema'),
    cell: ({ row }) => <span className="font-medium">{row.original.cinemaName}</span>,
  },
  {
    id: 'showtimes',
    header: t('Showtimes'),
    cell: ({ row }) => row.original.showtimeCount,
  },
  {
    id: 'revenue',
    header: t('Revenue'),
    cell: ({ row }) => <span className="font-medium">{formatCurrency(row.original.revenue)}</span>,
  },
  {
    id: 'tickets',
    header: t('Tickets sold'),
    cell: ({ row }) => row.original.ticketsSold,
  },
  {
    id: 'occupancy',
    header: t('Occupancy'),
    cell: ({ row }) => percent(row.original.occupancyRate),
  },
];

const getConcessionColumns = (t: TFunction<'admin'>): ColumnDef<ConcessionReportItemDto>[] => [
  {
    id: 'name',
    header: t('Item', { context: 'concession' }),
    cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
  },
  {
    id: 'quantity',
    header: t('Quantity'),
    cell: ({ row }) => row.original.quantity,
  },
  {
    id: 'revenue',
    header: t('Revenue'),
    cell: ({ row }) => <span className="font-medium">{formatCurrency(row.original.revenue)}</span>,
  },
];

type SectionErrorProps = {
  title: string;
  error: unknown;
  onRetry: () => void;
};

function SectionError({ title, error, onRetry }: SectionErrorProps) {
  const { t } = useTranslation('admin');
  return (
    <Alert variant="error">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-3">
        <span>{getErrorMessage(error)}</span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t('Try again')}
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
  const { t } = useTranslation('admin');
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
        meta: t('{{count}} ticket · {{rate}} occupancy', {
          count: c.ticketsSold,
          rate: percent(c.occupancyRate),
        }),
      })),
    [cinemaRows, t],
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

  const dayColumns = useMemo(() => getDayColumns(t), [t]);
  const movieColumns = useMemo(() => getMovieColumns(t), [t]);
  const cinemaColumns = useMemo(() => getCinemaColumns(t), [t]);
  const concessionColumns = useMemo(() => getConcessionColumns(t), [t]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{t('Reports')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Revenue, ticket sales, occupancy and concessions by show date.')}
          </p>
        </div>
        <Button variant="outline" onClick={refetchAll} disabled={!reportReady || isAnyFetching}>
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
              idPrefix="reports"
              from={query.from}
              to={query.to}
              onChange={(next) => update(next)}
              invalidHint={query.invalid ? t(INVALID_HINTS[query.invalid]) : null}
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
                {t('Movie')}
              </Label>
              <Select
                value={query.movieId ?? ALL}
                onValueChange={(v) => update({ movieId: v === ALL ? undefined : v })}
              >
                <SelectTrigger id="reports-movie" className="w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('All movies')}</SelectItem>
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
              <AlertTitle>{t('Invalid date range')}</AlertTitle>
              <AlertDescription>
                {t('Adjust the start and end dates to view this report.')}
              </AlertDescription>
            </Alert>
          ) : (
            <div className="space-y-8">
              {/* Section 1: Overview KPIs + Daily Time-Series Charts (#273) */}
              <section aria-labelledby="report-overview-heading" className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="report-overview-heading" className="text-base font-semibold">
                    {t('Overview')}
                  </h2>
                  {overview?.previous ? (
                    <BusyArea busy={overviewQuery.isFetching}>
                      <p className="text-xs text-muted-foreground">
                        {t('Compared with {{from}} – {{to}}', {
                          from: formatDate(overview.previous.from),
                          to: formatDate(overview.previous.to),
                        })}
                      </p>
                    </BusyArea>
                  ) : null}
                </div>

                {overviewQuery.isError ? (
                  <SectionError
                    title={t('Could not load the overview report')}
                    error={overviewQuery.error}
                    onRetry={() => void overviewQuery.refetch()}
                  />
                ) : (
                  <BusyArea busy={overviewQuery.isFetching} className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                      <KpiCard
                        className="sm:col-span-2"
                        label={t('Revenue')}
                        isLoading={overviewQuery.isPending}
                        value={summary ? formatCurrency(summary.revenue) : t('No data')}
                        hint={
                          summary
                            ? formatChangeHint(t, summary.revenue, previousSummary?.revenue)
                            : undefined
                        }
                      />
                      <KpiCard
                        label={t('Tickets sold')}
                        isLoading={overviewQuery.isPending}
                        value={summary ? String(summary.ticketsSold) : t('No data')}
                        hint={
                          summary
                            ? `${t('{{count}} seat', { count: summary.seatsSold })} · ${formatChangeHint(t, summary.ticketsSold, previousSummary?.ticketsSold)}`
                            : undefined
                        }
                      />
                      <KpiCard
                        label={t('Occupancy')}
                        isLoading={overviewQuery.isPending}
                        value={summary ? percent(summary.occupancyRate) : t('No data')}
                        hint={
                          summary
                            ? formatOccupancyHint(
                                t,
                                summary.occupancyRate,
                                previousSummary?.occupancyRate,
                                previousSummary !== null,
                              )
                            : undefined
                        }
                      />
                      <KpiCard
                        label={t('Paid orders')}
                        isLoading={overviewQuery.isPending}
                        value={summary ? String(summary.paidOrders) : t('No data')}
                        hint={
                          summary
                            ? formatChangeHint(t, summary.paidOrders, previousSummary?.paidOrders)
                            : undefined
                        }
                      />
                      <KpiCard
                        label={t('Cancelled orders')}
                        isLoading={overviewQuery.isPending}
                        value={summary ? String(summary.cancelledOrders) : t('No data')}
                        hint={
                          summary
                            ? t('Retained {{amount}}', {
                                amount: formatCurrency(summary.retainedRevenue),
                              })
                            : undefined
                        }
                      />
                    </div>

                    {summary ? (
                      <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg border border-white/10 bg-surface/60 px-4 py-2.5 text-xs text-muted-foreground">
                        <span>
                          {t('Tickets')}:{' '}
                          <strong className="font-medium text-foreground">
                            {formatCurrency(summary.ticketRevenue)}
                          </strong>
                        </span>
                        <span>
                          {t('Concessions')}:{' '}
                          <strong className="font-medium text-foreground">
                            {formatCurrency(summary.concessionRevenue)}
                          </strong>
                        </span>
                        <span>
                          {t('Retained (cancellation fee)')}:{' '}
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
                          {t('Revenue')}
                        </h3>
                        <TimeSeriesChart
                          label={t('Revenue')}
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
                          {t('Tickets sold')}
                        </h3>
                        <TimeSeriesChart
                          label={t('Tickets sold')}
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
                          {t('Occupancy')}
                        </h3>
                        <TimeSeriesChart
                          label={t('Occupancy')}
                          variant="line"
                          points={chartPoints(overview, 'occupancyRate')}
                          formatValue={percent}
                          formatTick={(v) => `${Math.round(v * 100)}%`}
                        />
                      </section>
                    </div>

                    <section aria-labelledby="report-by-day" className="space-y-2">
                      <h3 id="report-by-day" className="text-sm font-semibold">
                        {t('By day')}
                      </h3>
                      <DataTable
                        label={t('Revenue by day')}
                        columns={dayColumns}
                        data={Array.isArray(overview?.byDay) ? overview.byDay : undefined}
                        isLoading={overviewQuery.isPending}
                        emptyMessage={t('No data in this period')}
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
                    {t('Movie rankings')}
                  </h2>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="reports-movie-sort" className="text-xs text-muted-foreground">
                      {t('Sort by')}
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
                            {t(MOVIE_SORT_LABELS[key])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {movieRankingsQuery.isError ? (
                  <SectionError
                    title={t('Could not load movie rankings')}
                    error={movieRankingsQuery.error}
                    onRetry={() => void movieRankingsQuery.refetch()}
                  />
                ) : (
                  <BusyArea busy={movieRankingsQuery.isFetching}>
                    <DataTable
                      label={t('Movie rankings')}
                      columns={movieColumns}
                      data={movieRows}
                      isLoading={movieRankingsQuery.isPending}
                      emptyMessage={t('No movies with screenings in this period')}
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
                    {t('Cinema comparison')}
                  </h2>
                  {cinemaComparisonQuery.isError ? (
                    <SectionError
                      title={t('Could not load cinema comparison')}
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
                          label={t('Cinema comparison')}
                          items={cinemaBars}
                          formatValue={formatCurrency}
                          isLoading={cinemaComparisonQuery.isPending}
                          emptyMessage={t('No cinema data in this period')}
                        />
                      </div>
                      <div className="min-w-0 lg:col-span-3">
                        <DataTable
                          label={t('Cinema comparison table')}
                          columns={cinemaColumns}
                          data={cinemaRows}
                          isLoading={cinemaComparisonQuery.isPending}
                          emptyMessage={t('No cinema data in this period')}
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
                  {t('Occupancy by time slot')}
                </h2>
                {timeSlotsQuery.isError ? (
                  <SectionError
                    title={t('Could not load time-slot occupancy')}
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
                  {t('Top concessions')}
                </h2>
                {concessionsQuery.isError ? (
                  <SectionError
                    title={t('Could not load concessions report')}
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
                        label={t('Top concessions')}
                        items={concessionBars}
                        formatValue={(quantity) => t('{{count}} sold', { count: quantity })}
                        isLoading={concessionsQuery.isPending}
                        emptyMessage={t('No concession sales in this period')}
                      />
                    </div>
                    <div className="min-w-0">
                      <DataTable
                        label={t('Top concessions table')}
                        columns={concessionColumns}
                        data={concessionRows}
                        isLoading={concessionsQuery.isPending}
                        emptyMessage={t('No concession sales in this period')}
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
