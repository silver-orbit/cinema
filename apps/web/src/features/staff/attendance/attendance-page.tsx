import { useGetShowtime } from '@/api/generated/endpoints/showtimes/showtimes';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { RotateCwIcon, TriangleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSession } from '@/features/auth/session';
import { useShowtimeAttendance } from '@/features/staff/attendance/attendance.queries';
import { AttendanceTable } from '@/features/staff/attendance/attendance-table';
import { NoCinemaAssigned } from '@/features/staff/working-cinema';
import { formatDate, formatTime } from '@/lib/format';

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'checked_in', label: 'Checked in' },
  { value: 'not_checked_in', label: 'Not checked in' },
] as const;

function StatCard({ label, value }: { label: string; value: number | undefined }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4" aria-busy={value === undefined}>
      <p className="text-xs tracking-wide text-muted-foreground uppercase">{label}</p>
      {value === undefined ? (
        <Skeleton className="mt-2 h-7 w-14" />
      ) : (
        <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      )}
    </div>
  );
}

export function AttendancePage() {
  const { id = '' } = useParams();
  const { user } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusParam = searchParams.get('status');
  const status = STATUS_FILTERS.some((f) => f.value === statusParam) ? statusParam! : 'all';
  const q = searchParams.get('q') ?? '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  const [searchInput, setSearchInput] = useState(q);
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  // Resync the search box with the new screening's filters on showtime switch.
  useEffect(() => {
    setSearchInput(searchParamsRef.current.get('q') ?? '');
  }, [id]);

  const updateParams = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === '') next.delete(key);
      else next.set(key, value);
    }
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      if (trimmed === (searchParamsRef.current.get('q') ?? '')) return;
      updateParams({ q: trimmed || undefined });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput, id]);

  const showtimeQuery = useGetShowtime(id);
  const showtime = showtimeQuery.data?.data;

  // Cinema-scoped roles may only view their own cinema's screenings.
  const outOfScope =
    !!user &&
    user.role !== 'admin' &&
    !!user.cinemaId &&
    !!showtime &&
    showtime.cinemaId !== user.cinemaId;

  // Don't ask for another cinema's list: fetch only once scope is confirmed.
  const canView = !!user && (user.role === 'admin' || !!user.cinemaId) && !!showtime && !outOfScope;
  const attendanceQuery = useShowtimeAttendance(
    id,
    {
      status: status === 'all' ? undefined : (status as 'checked_in' | 'not_checked_in'),
      q: q || undefined,
      page,
    },
    canView,
  );
  const response = attendanceQuery.data;

  const emptyMessage = useMemo(() => {
    if (q || status !== 'all') return 'No tickets match the current filters.';
    return 'No tickets sold for this screening.';
  }, [q, status]);

  // Back links keep the admin's cinema and return to the screening's business date.
  const backHref = useMemo(() => {
    const params = new URLSearchParams();
    if (user?.role === 'admin') {
      const cinemaId = searchParams.get('cinemaId');
      if (cinemaId) params.set('cinemaId', cinemaId);
    }
    if (showtime?.showDate) params.set('date', showtime.showDate);
    const suffix = params.toString();
    return `/staff/showtimes${suffix ? `?${suffix}` : ''}`;
  }, [user, searchParams, showtime]);

  if (user?.role !== 'admin' && !user?.cinemaId) {
    return <NoCinemaAssigned />;
  }

  if (showtimeQuery.isError || outOfScope) {
    return (
      <div className="max-w-lg rounded-2xl border border-border bg-card p-6">
        <h1 className="text-lg font-semibold">Showtime not available</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This showtime is outside your cinema or does not exist.
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link to={backHref}>Back to showtimes</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link to={backHref} className="underline-offset-4 hover:underline">
            Attendance
          </Link>
        </p>
        <h1 className="mt-1 text-lg font-semibold">
          {showtime ? `${showtime.movie.title} — ${showtime.room.name}` : 'Screening attendance'}
        </h1>
        {showtime && (
          <p className="mt-0.5 text-sm text-muted-foreground">
            {formatDate(showtime.startAt)} at {formatTime(showtime.startAt)} ·{' '}
            {showtime.cinema.name}
          </p>
        )}
      </div>

      {showtime?.status === 'cancelled' && (
        <Alert variant="warning" className="max-w-2xl">
          <TriangleAlertIcon className="size-4" aria-hidden="true" />
          <AlertTitle>This screening was cancelled</AlertTitle>
          <AlertDescription>The attendance list is shown read-only for reference.</AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Total tickets" value={response?.summary.totalTickets} />
        <StatCard label="Checked in" value={response?.summary.checkedIn} />
        <StatCard label="Remaining" value={response?.summary.notCheckedIn} />
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <Select
          value={status}
          onValueChange={(v) => updateParams({ status: v === 'all' ? undefined : v })}
        >
          <SelectTrigger aria-label="Status filter" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((f) => (
              <SelectItem key={f.value} value={f.value}>
                {f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="search"
          aria-label="Search seat or guest"
          placeholder="Search seat or guest"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="w-56"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={() => void attendanceQuery.refetch()}
          disabled={attendanceQuery.isFetching}
        >
          <RotateCwIcon
            className={attendanceQuery.isFetching ? 'size-4 animate-spin' : 'size-4'}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      <AttendanceTable
        items={response?.data}
        isLoading={attendanceQuery.isPending}
        error={attendanceQuery.isError ? attendanceQuery.error : undefined}
        onRetry={() => void attendanceQuery.refetch()}
        emptyMessage={emptyMessage}
        pageIndex={page - 1}
        total={response?.meta.total ?? 0}
        onPageChange={(pageIndex) => updateParams({ page: String(pageIndex + 1) })}
      />
    </div>
  );
}
