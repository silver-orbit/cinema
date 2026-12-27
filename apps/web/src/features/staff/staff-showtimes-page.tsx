import type { ShowtimeSchedule } from '@/api/generated/model';
import { Link, useSearchParams } from 'react-router';
import type { TFunction } from 'i18next';
import type { ColumnDef } from '@tanstack/react-table';
import { useTranslation } from 'react-i18next';
import { DataTable } from '@/components/data-table/data-table';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAllShowtimes } from '@/features/pricing/pricing.queries';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { useWorkingCinema } from '@/features/staff/use-working-cinema';
import { NoCinemaAssigned, WorkingCinemaSelect } from '@/features/staff/working-cinema';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';

const SHOWTIMES_PAGE_SIZE = 10;

const STATUS_STYLES: Record<ShowtimeSchedule['status'], { label: string; className: string }> = {
  draft: {
    label: tKey('Draft', 'staff'),
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  published: {
    label: tKey('Published', 'staff'),
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  cancelled: {
    label: tKey('Cancelled', 'staff'),
    className: 'border-border bg-white/5 text-muted-foreground line-through',
  },
};

/** Last column links into attendance; `link` keeps the admin cinemaId param. */
function makeColumns(
  t: TFunction<'staff'>,
  link: (id: string) => string,
): ColumnDef<ShowtimeSchedule>[] {
  return [
    {
      accessorKey: 'startAt',
      header: t('Time'),
      cell: ({ row }) => formatTime(row.original.startAt),
    },
    {
      accessorKey: 'movie',
      header: t('Movie'),
      cell: ({ row }) => row.original.movie.title,
    },
    {
      accessorKey: 'room',
      header: t('Room'),
      cell: ({ row }) => row.original.room.name,
    },
    {
      accessorKey: 'status',
      header: t('Status'),
      cell: ({ row }) => {
        const cfg = STATUS_STYLES[row.original.status];
        return (
          <span
            className={cn(
              'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
              cfg.className,
            )}
          >
            {t(cfg.label)}
          </span>
        );
      },
    },
    {
      id: 'attendance',
      header: '',
      cell: ({ row }) => (
        <Link
          to={link(row.original.id)}
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          aria-label={t('Attendance for {{title}} at {{time}}', {
            title: row.original.movie.title,
            time: formatTime(row.original.startAt),
          })}
        >
          {t('Attendance')}
        </Link>
      ),
    },
  ];
}

export function StaffShowtimesPage() {
  const { t } = useTranslation('staff');
  const { working, cinemaId } = useWorkingCinema();
  const [searchParams, setSearchParams] = useSearchParams();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get('date') ?? '')
    ? searchParams.get('date')!
    : businessToday();
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  const showtimesQuery = useAllShowtimes(
    { from: date, to: date, cinemaId: cinemaId ?? undefined },
    !!cinemaId,
  );
  const showtimes = (showtimesQuery.data ?? [])
    .filter((s) => s.status === 'published' || s.status === 'cancelled')
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const pageCount = Math.max(1, Math.ceil(showtimes.length / SHOWTIMES_PAGE_SIZE));
  const pageIndex = showtimesQuery.data ? Math.min(page - 1, pageCount - 1) : page - 1;

  const setDate = (value: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('date', value || businessToday());
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  };

  const setPage = (nextPage: number) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextPage <= 1) next.delete('page');
        else next.set('page', String(nextPage));
        return next;
      },
      { replace: true },
    );
  };

  const attendanceLink = (id: string) => {
    const suffix = new URLSearchParams();
    if (working.mode === 'select' && working.cinemaId) suffix.set('cinemaId', working.cinemaId);
    if (pageIndex > 0) suffix.set('showtimesPage', String(pageIndex + 1));
    const query = suffix.toString();
    return `${id}/attendance${query ? `?${query}` : ''}`;
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <WorkingCinemaSelect />
        <div className="grid gap-1.5">
          <Label htmlFor="showtime-date">{t('Date')}</Label>
          <Input
            id="showtime-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-44"
          />
        </div>
      </div>

      {working.mode === 'missing' ? (
        <NoCinemaAssigned />
      ) : !cinemaId ? (
        <p className="text-sm text-muted-foreground">
          {t('Select a working cinema to list showtimes.')}
        </p>
      ) : (
        <DataTable
          columns={makeColumns(t, attendanceLink)}
          data={showtimes}
          label={t('Showtimes')}
          isLoading={showtimesQuery.isLoading}
          error={
            showtimesQuery.isError
              ? t('Could not load showtimes. Check your connection and try again.')
              : undefined
          }
          onRetry={() => void showtimesQuery.refetch()}
          emptyMessage={t('No showtimes scheduled for this date.')}
          pageSize={SHOWTIMES_PAGE_SIZE}
          pagination={{ pageIndex, pageSize: SHOWTIMES_PAGE_SIZE }}
          onPaginationChange={(p) => setPage(p.pageIndex + 1)}
        />
      )}
    </div>
  );
}
