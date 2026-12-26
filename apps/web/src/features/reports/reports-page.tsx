import type { ColumnDef } from '@tanstack/react-table';
import { RotateCwIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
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
import { formatCurrency, formatDate } from '@/lib/format';
import { TimeSeriesChart, type ChartPoint } from './charts/time-series-chart';
import type { OverviewDay, OverviewReportResponse } from './reports.fixture';
import { useAllMovies, useOverviewReport } from './reports.queries';
import { parseReportsParams, serializeReportsParams, type ReportsQuery } from './reports.search';

const ALL = '__all__';

const INVALID_HINTS = {
  date: 'Enter both dates as YYYY-MM-DD.',
  order: 'The end date must not be before the start date.',
  range: 'Date range is limited to 31 days.',
} as const;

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
  report: OverviewReportResponse | undefined,
  key: 'revenue' | 'ticketsSold' | 'occupancyRate',
): ChartPoint[] => (report?.byDay ?? []).map((d) => ({ date: d.date, value: d[key] }));

const dayColumns: ColumnDef<OverviewDay>[] = [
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
  const reportOptions = useMemo(
    () => ({
      cinemas:
        isAdmin && cinemas.length > 0
          ? cinemas.map((c) => ({ id: c.id, name: c.name }))
          : undefined,
      movies:
        movies.length > 0
          ? movies.map((m) => ({ id: m.id, title: m.title, posterUrl: m.posterUrl ?? null }))
          : undefined,
    }),
    [isAdmin, cinemas, movies],
  );

  const refsReady =
    !missingCinema && (!isAdmin || !cinemasQuery.isLoading) && !moviesQuery.isLoading;
  const reportReady = refsReady && !query.invalid;
  const baseFilter = useMemo(
    () => ({
      from: query.from,
      to: query.to,
      cinemaId: effectiveCinemaId,
      movieId: query.movieId,
    }),
    [query.from, query.to, effectiveCinemaId, query.movieId],
  );

  const overviewQuery = useOverviewReport(baseFilter, reportReady, reportOptions);

  const update = (patch: Partial<ReportsQuery>) => {
    setSearchParams(serializeReportsParams({ ...query, ...patch }));
  };

  const overview = overviewQuery.data;
  const summary = overview?.summary ?? null;
  const previousSummary = overview?.previous.summary ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Revenue, ticket sales and occupancy by show date.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            if (reportReady) void overviewQuery.refetch();
          }}
          disabled={!reportReady || overviewQuery.isFetching}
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
            <section aria-labelledby="report-overview-heading" className="space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="report-overview-heading" className="text-base font-semibold">
                  Overview
                </h2>
                {overview?.previous ? (
                  <p className="text-xs text-muted-foreground">
                    Compared with {formatDate(overview.previous.from)} –{' '}
                    {formatDate(overview.previous.to)}
                  </p>
                ) : null}
              </div>

              {overviewQuery.isError ? (
                <Alert variant="error">
                  <AlertTitle>Could not load the overview report</AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center gap-3">
                    <span>Please try again.</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void overviewQuery.refetch()}
                    >
                      Try again
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                    <KpiCard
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
                        summary ? `Retained ${formatCurrency(summary.retainedRevenue)}` : undefined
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
                        Retained (20% cancellation fee):{' '}
                        <strong className="font-medium text-foreground">
                          {formatCurrency(summary.retainedRevenue)}
                        </strong>
                      </span>
                    </div>
                  ) : null}

                  <div
                    className={`space-y-3 ${overviewQuery.isFetching ? 'opacity-60' : ''}`}
                    aria-busy={overviewQuery.isFetching}
                  >
                    <p className="text-xs text-muted-foreground">
                      Fixture data (awaiting #273 API)
                    </p>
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
                  </div>

                  <section aria-labelledby="report-by-day" className="space-y-2">
                    <h3 id="report-by-day" className="text-sm font-semibold">
                      By day
                    </h3>
                    <DataTable
                      label="Revenue by day"
                      columns={dayColumns}
                      data={overview?.byDay}
                      isLoading={overviewQuery.isPending}
                      emptyMessage="No data in this period"
                      getRowId={(row) => row.date}
                    />
                  </section>
                </>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
