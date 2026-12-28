import { RotateCwIcon, TriangleAlertIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useGetShowtime } from '@/api/generated/endpoints/showtimes/showtimes';
import { ListShowtimeAttendanceStatus } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import {
  ATTENDANCE_PAGE_SIZE,
  useShowtimeAttendance,
} from '@/features/staff/attendance/attendance.queries';
import { AttendanceTable } from '@/features/staff/attendance/attendance-table';
import { NoCinemaAssigned } from '@/features/staff/working-cinema';
import { tKey } from '@/i18n';
import { formatDate, formatTime } from '@/lib/format';

const ATTENDANCE_STATUSES = [
  ListShowtimeAttendanceStatus.checked_in,
  ListShowtimeAttendanceStatus.not_checked_in,
] as const;

const STATUS_FILTERS = [
  { value: 'all', label: tKey('All', 'staff') },
  { value: ListShowtimeAttendanceStatus.checked_in, label: tKey('Checked in', 'staff') },
  { value: ListShowtimeAttendanceStatus.not_checked_in, label: tKey('Not checked in', 'staff') },
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number]['value'];

function isAttendanceStatus(value: string | null): value is ListShowtimeAttendanceStatus {
  return !!value && (ATTENDANCE_STATUSES as readonly string[]).includes(value);
}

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
  const { t } = useTranslation('staff');
  const { id = '' } = useParams();
  const { user } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();

  const statusParam = searchParams.get('status');
  const status: StatusFilter = isAttendanceStatus(statusParam) ? statusParam : 'all';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  // Search keyword may contain guest names (PII), so keep it in component state — never in the URL.
  // Scoping state by showtime id resets both input and active query immediately on showtime switch.
  const [searchState, setSearchState] = useState<{ id: string; input: string; debounced: string }>({
    id,
    input: '',
    debounced: '',
  });
  const searchInput = searchState.id === id ? searchState.input : '';
  const debouncedQuery = searchState.id === id ? searchState.debounced : '';

  const updateParams = useCallback(
    (patch: Record<string, string | undefined>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            if (value === undefined || value === '') next.delete(key);
            else next.set(key, value);
          }
          if (!('page' in patch)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  // Debounce search input and reset to page 1 when the active keyword changes.
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQuery) return;
    const timer = setTimeout(() => {
      setSearchState((prev) =>
        prev.id === id ? { ...prev, debounced: trimmed } : { id, input: '', debounced: '' },
      );
      setSearchParams(
        (prev) => {
          if (!prev.has('page')) return prev;
          const next = new URLSearchParams(prev);
          next.delete('page');
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [id, searchInput, debouncedQuery, setSearchParams]);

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
      status: status === 'all' ? undefined : status,
      q: debouncedQuery || undefined,
      page,
      limit: ATTENDANCE_PAGE_SIZE,
    },
    canView,
  );
  const response = attendanceQuery.data;

  const emptyMessage = useMemo(() => {
    if (debouncedQuery || status !== 'all') return t('No tickets match the current filters.');
    return t('No tickets sold for this screening.');
  }, [debouncedQuery, status, t]);

  // Back links keep the admin's cinema, list page, and return to the screening's business date.
  const backHref = useMemo(() => {
    const params = new URLSearchParams();
    if (user?.role === 'admin') {
      const cinemaId = searchParams.get('cinemaId');
      if (cinemaId) params.set('cinemaId', cinemaId);
    }
    if (showtime?.showDate) params.set('date', showtime.showDate);
    const showtimesPage = Math.max(1, Number(searchParams.get('showtimesPage')) || 1);
    if (showtimesPage > 1) params.set('page', String(showtimesPage));
    const suffix = params.toString();
    return `/staff/showtimes${suffix ? `?${suffix}` : ''}`;
  }, [user, searchParams, showtime]);

  if (user?.role !== 'admin' && !user?.cinemaId) {
    return <NoCinemaAssigned />;
  }

  const isShowtimeNotFound =
    (showtimeQuery.error instanceof ApiError && showtimeQuery.error.status === 404) ||
    (attendanceQuery.error instanceof ApiError && attendanceQuery.error.status === 404);

  if (isShowtimeNotFound || outOfScope) {
    return (
      <div className="max-w-lg rounded-2xl border border-border bg-card p-6">
        <h1 className="text-lg font-semibold">{t('Showtime not available')}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('This showtime is outside your cinema or does not exist.')}
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link to={backHref}>{t('Back to showtimes')}</Link>
        </Button>
      </div>
    );
  }

  if (showtimeQuery.isError) {
    return (
      <div className="max-w-lg rounded-2xl border border-border bg-card p-6">
        <h1 className="text-lg font-semibold">{t('Could not load showtime')}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{getErrorMessage(showtimeQuery.error)}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void showtimeQuery.refetch()}>
            <RotateCwIcon className="size-4" aria-hidden="true" />
            {t('Try again')}
          </Button>
          <Button asChild variant="ghost">
            <Link to={backHref}>{t('Back to showtimes')}</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div>
        <p className="text-sm text-muted-foreground">
          <Link to={backHref} className="underline-offset-4 hover:underline">
            {t('Attendance')}
          </Link>
        </p>
        <h1 className="mt-1 text-lg font-semibold">
          {showtime ? `${showtime.movie.title} — ${showtime.room.name}` : t('Screening attendance')}
        </h1>
        {showtime && (
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t('{{date}} at {{time}}', {
              date: formatDate(showtime.startAt),
              time: formatTime(showtime.startAt),
            })}{' '}
            · {showtime.cinema.name}
          </p>
        )}
      </div>

      {showtime?.status === 'cancelled' && (
        <Alert variant="warning" className="max-w-2xl">
          <TriangleAlertIcon className="size-4" aria-hidden="true" />
          <AlertTitle>{t('This screening was cancelled')}</AlertTitle>
          <AlertDescription>
            {t('The attendance list is shown read-only for reference.')}
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label={t('Total tickets')} value={response?.summary.totalTickets} />
        <StatCard label={t('Checked in')} value={response?.summary.checkedIn} />
        <StatCard label={t('Remaining')} value={response?.summary.notCheckedIn} />
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <Select
          value={status}
          onValueChange={(v) => updateParams({ status: v === 'all' ? undefined : v })}
        >
          <SelectTrigger aria-label={t('Status filter')} className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_FILTERS.map((f) => (
              <SelectItem key={f.value} value={f.value}>
                {t(f.label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="search"
          aria-label={t('Search seat or guest')}
          placeholder={t('Search seat or guest')}
          maxLength={100}
          value={searchInput}
          onChange={(e) => {
            const nextInput = e.target.value;
            setSearchState((prev) => ({
              id,
              input: nextInput,
              debounced: prev.id === id ? prev.debounced : '',
            }));
          }}
          className="w-56"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            if (canView) void attendanceQuery.refetch();
          }}
          disabled={!canView || attendanceQuery.isFetching}
        >
          <RotateCwIcon
            className={attendanceQuery.isFetching ? 'size-4 animate-spin' : 'size-4'}
            aria-hidden="true"
          />
          {t('Refresh')}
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
