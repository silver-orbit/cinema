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
import type { ReportDay, ReportMovie, ReportResponse } from './reports.fixture';
import { useAllMovies, useReport } from './reports.queries';
import { parseReportsParams, serializeReportsParams, type ReportsQuery } from './reports.search';

const ALL = '__all__';

const INVALID_HINTS = {
  date: 'Enter both dates as YYYY-MM-DD.',
  order: 'The end date must not be before the start date.',
  range: 'Date range is limited to 31 days.',
} as const;

const percent = (rate: number | null) => (rate === null ? '—' : `${Math.round(rate * 100)}%`);

const chartPoints = (
  report: ReportResponse | undefined,
  key: 'revenue' | 'ticketsSold' | 'occupancyRate',
): ChartPoint[] => (report?.byDay ?? []).map((d) => ({ date: d.date, value: d[key] }));

const dayColumns: ColumnDef<ReportDay>[] = [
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

const movieColumns: ColumnDef<ReportMovie>[] = [
  { id: 'movie', header: 'Movie', cell: ({ row }) => row.original.movieTitle },
  {
    id: 'revenue',
    header: 'Revenue',
    cell: ({ row }) => <span className="font-medium">{formatCurrency(row.original.revenue)}</span>,
  },
  { id: 'tickets', header: 'Tickets sold', cell: ({ row }) => row.original.ticketsSold },
];

export function ReportsPage() {
  const { user } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const lockedCinemaId = user?.role === 'manager' ? (user.cinemaId ?? undefined) : undefined;
  const missingCinema = user?.role === 'manager' && !user.cinemaId;

  const query = useMemo(
    () => parseReportsParams(searchParams, businessToday(), lockedCinemaId),
    [searchParams, lockedCinemaId],
  );
  const effectiveCinemaId = lockedCinemaId ?? query.cinemaId;

  const cinemasQuery = useAllCinemas({}, !missingCinema);
  const moviesQuery = useAllMovies(!missingCinema);
  const cinemas = useMemo(() => cinemasQuery.data ?? [], [cinemasQuery.data]);
  const movies = useMemo(() => moviesQuery.data ?? [], [moviesQuery.data]);
  const reportOptions = useMemo(
    () => ({
      cinemas: cinemas.length > 0 ? cinemas.map((c) => ({ id: c.id, name: c.name })) : undefined,
      movies: movies.length > 0 ? movies.map((m) => ({ id: m.id, title: m.title })) : undefined,
    }),
    [cinemas, movies],
  );

  const refsReady = !missingCinema && !cinemasQuery.isLoading && !moviesQuery.isLoading;
  const reportReady = refsReady && !query.invalid;
  const reportQuery = useReport(
    { cinemaId: effectiveCinemaId, movieId: query.movieId, from: query.from, to: query.to },
    reportReady,
    reportOptions,
  );
  const report = reportQuery.data;

  const update = (patch: Partial<ReportsQuery>) => {
    setSearchParams(serializeReportsParams({ ...query, ...patch }));
  };

  const summary = report?.summary;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Revenue, tickets sold and occupancy per period.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            if (reportReady) void reportQuery.refetch();
          }}
          disabled={!reportReady || reportQuery.isFetching}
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
            <CinemaFilter
              id="reports-cinema"
              value={effectiveCinemaId}
              cinemas={cinemas}
              locked={!!lockedCinemaId}
              onChange={(cinemaId) => update({ cinemaId })}
            />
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
          ) : reportQuery.isError ? (
            <Alert variant="error">
              <AlertTitle>Could not load the report</AlertTitle>
              <AlertDescription className="flex items-center gap-3">
                Please try again.
                <Button variant="outline" size="sm" onClick={() => void reportQuery.refetch()}>
                  Try again
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                <KpiCard
                  label="Revenue"
                  isLoading={reportQuery.isPending}
                  value={summary ? formatCurrency(summary.revenue) : 'No data'}
                />
                <KpiCard
                  label="Tickets sold"
                  isLoading={reportQuery.isPending}
                  value={summary ? String(summary.ticketsSold) : 'No data'}
                />
                <KpiCard
                  label="Paid orders"
                  isLoading={reportQuery.isPending}
                  value={summary ? String(summary.ordersPaid) : 'No data'}
                />
                <KpiCard
                  label="Cancelled / refunded"
                  isLoading={reportQuery.isPending}
                  value={
                    summary ? `${summary.ordersCancelled} / ${summary.ordersRefunded}` : 'No data'
                  }
                />
                <KpiCard
                  label="Occupancy"
                  isLoading={reportQuery.isPending}
                  value={summary ? percent(summary.occupancyRate) : 'No data'}
                />
              </div>

              <div
                className={`space-y-2 ${reportQuery.isFetching ? 'opacity-60' : ''}`}
                aria-busy={reportQuery.isFetching}
              >
                <p className="text-xs text-muted-foreground">Sample data</p>
                <div className="grid gap-4 lg:grid-cols-2">
                  <section aria-labelledby="chart-revenue" className="space-y-2 lg:col-span-2">
                    <h2 id="chart-revenue" className="text-sm font-semibold">
                      Revenue
                    </h2>
                    <TimeSeriesChart
                      label="Revenue"
                      variant="bar"
                      points={chartPoints(report, 'revenue')}
                      formatValue={formatCurrency}
                    />
                  </section>
                  <section aria-labelledby="chart-tickets" className="space-y-2">
                    <h2 id="chart-tickets" className="text-sm font-semibold">
                      Tickets sold
                    </h2>
                    <TimeSeriesChart
                      label="Tickets sold"
                      variant="bar"
                      points={chartPoints(report, 'ticketsSold')}
                      formatValue={(v) => String(Math.round(v))}
                    />
                  </section>
                  <section aria-labelledby="chart-occupancy" className="space-y-2">
                    <h2 id="chart-occupancy" className="text-sm font-semibold">
                      Occupancy
                    </h2>
                    <TimeSeriesChart
                      label="Occupancy"
                      variant="line"
                      points={chartPoints(report, 'occupancyRate')}
                      formatValue={percent}
                      formatTick={(v) => `${Math.round(v * 100)}%`}
                    />
                  </section>
                </div>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <section aria-labelledby="report-by-day" className="space-y-2">
                  <h2 id="report-by-day" className="text-sm font-semibold">
                    By day
                  </h2>
                  <DataTable
                    label="Revenue by day"
                    columns={dayColumns}
                    data={report?.byDay}
                    isLoading={reportQuery.isPending}
                    emptyMessage="No data in this period"
                    getRowId={(row) => row.date}
                  />
                </section>
                <section aria-labelledby="report-by-movie" className="space-y-2">
                  <h2 id="report-by-movie" className="text-sm font-semibold">
                    By movie
                  </h2>
                  <DataTable
                    label="Revenue by movie"
                    columns={movieColumns}
                    data={report?.byMovie.map((m) => ({
                      ...m,
                      movieTitle: movies.find((x) => x.id === m.movieId)?.title ?? m.movieTitle,
                    }))}
                    isLoading={reportQuery.isPending}
                    emptyMessage="No data in this period"
                    getRowId={(row) => row.movieId}
                  />
                </section>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
