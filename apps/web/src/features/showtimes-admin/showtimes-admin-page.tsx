import { can } from '@repo/contracts';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { EllipsisIcon, PlusIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useBlocker, useLocation, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { getErrorMessage } from '@/api/errors';
import { useListCinemas } from '@/api/generated/endpoints/cinemas/cinemas';
import { useListRooms } from '@/api/generated/endpoints/rooms/rooms';
import {
  getGetShowtimeQueryKey,
  getListShowtimesQueryKey,
  getPreviewShowtimePricesQueryKey,
  listShowtimes,
  useDeleteShowtime,
  useListShowtimes,
  usePublishShowtime,
} from '@/api/generated/endpoints/showtimes/showtimes';
import {
  ListShowtimesStatus,
  ShowtimeAdminStatus,
  type ShowtimeSchedule,
} from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table/data-table';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useSession } from '@/features/auth/session';
import { CancelShowtimeDialog } from '@/features/showtimes-admin/cancel-showtime-dialog';
import { ACTION_LABELS, availableActions } from '@/features/showtimes-admin/showtime-actions';
import { ShowtimeFormDialog } from '@/features/showtimes-admin/showtime-form-dialog';
import { SalesWindowDialog } from '@/features/showtimes-admin/sales-window-dialog';
import {
  defaultRange,
  PAGE_SIZE,
  parseShowtimesParams,
  serializeShowtimesParams,
  toListShowtimesParams,
} from '@/features/showtimes-admin/showtimes-admin.search';
import { toVnDate } from '@/features/showtimes-admin/showtime.schema';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { formatScreeningDateTime } from '@/features/showtimes-admin/format';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatDate, formatScreeningVersion, formatTime } from '@/lib/format';
import { BatchReview, SelectionBar, selectStyle } from './batch-review';
import { allPages, LIMIT, type Action } from './schedule';
import { WeeklySchedule } from './weekly-schedule';

const ALL = '__all__';

const STATUS_STYLES: Record<ShowtimeSchedule['status'], { label: string; className: string }> = {
  [ShowtimeAdminStatus.draft]: {
    label: tKey('Draft', 'admin'),
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  [ShowtimeAdminStatus.published]: {
    label: tKey('Published', 'admin'),
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  [ShowtimeAdminStatus.cancelled]: {
    label: tKey('Cancelled', 'admin'),
    className: 'border-border bg-white/5 text-muted-foreground',
  },
};

const PHASE_LABELS: Record<string, string> = {
  scheduled: tKey('Scheduled', 'admin'),
  started: tKey('Started', 'admin'),
  completed: tKey('Completed', 'admin'),
};

function StatusBadge({ showtime }: { showtime: ShowtimeSchedule }) {
  const { t } = useTranslation('admin');
  const cfg = STATUS_STYLES[showtime.status];
  return (
    <div>
      <span
        className={cn(
          'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
          cfg.className,
        )}
      >
        {t(cfg.label)}
      </span>
      {showtime.status === 'published' && PHASE_LABELS[showtime.phase] && (
        <div className="mt-0.5 text-xs text-muted-foreground">
          {t(PHASE_LABELS[showtime.phase])}
        </div>
      )}
    </div>
  );
}

function SalesCell({ showtime }: { showtime: ShowtimeSchedule }) {
  const { t } = useTranslation('admin');
  const [now] = useState(() => Date.now());
  if (showtime.status === 'draft') {
    return (
      <span className="text-sm text-muted-foreground">
        {showtime.salesOpenAt
          ? t('Opens {{salesOpenAt}}', {
              salesOpenAt: formatScreeningDateTime(showtime.salesOpenAt),
            })
          : t('Opens: default')}
      </span>
    );
  }
  if (showtime.status === 'cancelled') {
    return <span className="text-muted-foreground">—</span>;
  }
  if (showtime.isOnSale) return <span className="text-sm text-emerald-300">{t('On sale')}</span>;
  if (showtime.salesOpenAt && new Date(showtime.salesOpenAt).getTime() > now) {
    return (
      <span className="text-sm">
        {t('Opens {{salesOpenAt}}', { salesOpenAt: formatScreeningDateTime(showtime.salesOpenAt) })}
      </span>
    );
  }
  return <span className="text-sm text-muted-foreground">{t('Closed', { context: 'sales' })}</span>;
}

type PendingAction =
  | { kind: 'edit'; showtime: ShowtimeSchedule }
  | { kind: 'salesWindow'; showtime: ShowtimeSchedule }
  | { kind: 'cancel'; showtime: ShowtimeSchedule }
  | { kind: 'publish'; showtime: ShowtimeSchedule }
  | { kind: 'delete'; showtime: ShowtimeSchedule };

export function ShowtimesAdminPage() {
  const { user } = useSession();
  return <SchedulePage key={`${user?.id}:${user?.role}:${user?.cinemaId}`} />;
}

function SchedulePage() {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  // Staff/managers only ever see their own cinema.
  const lockedCinemaId = user?.role !== 'admin' ? (user?.cinemaId ?? undefined) : undefined;
  const query = useMemo(
    () => parseShowtimesParams(searchParams, businessToday(), lockedCinemaId),
    [searchParams, lockedCinemaId],
  );
  const canManage = !!user && can(user.role, 'showtimes:manage');
  const effectiveCinemaId = lockedCinemaId ?? query.cinemaId;
  const { timeline } = query;
  const [pending, setPending] = useState<ShowtimeSchedule[]>([]);
  const [selected, setSelected] = useState<ShowtimeSchedule[]>([]);
  const [batch, setBatch] = useState<Action | null>(null);
  const bulk = canManage && (user?.role === 'admin' || !!lockedCinemaId);
  const scope = JSON.stringify([
    user?.id,
    query.from,
    query.to,
    effectiveCinemaId,
    query.roomId,
    query.status,
    timeline,
  ]);
  const [previousScope, setPreviousScope] = useState(scope);
  if (scope !== previousScope) {
    setPreviousScope(scope);
    setSelected([]);
    setBatch(null);
  }
  function toggle(rows: ShowtimeSchedule[]) {
    const next = new Map(selected.map((s) => [s.id, s]));
    const remove = rows.every((s) => next.has(s.id));
    for (const s of rows) {
      if (remove) next.delete(s.id);
      else next.set(s.id, s);
    }
    if (next.size > LIMIT) {
      toast.error(t('Select up to 100 screenings.'));
      return;
    }
    setSelected([...next.values()]);
  }
  function complete() {
    setSelected([]);
    setBatch(null);
  }

  const apiParams = useMemo(
    () => ({ ...toListShowtimesParams(query), cinemaId: effectiveCinemaId }),
    [query, effectiveCinemaId],
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [action, setAction] = useState<PendingAction | null>(null);

  const update = (patch: Partial<typeof query>, replace = true) => {
    setSearchParams(serializeShowtimesParams({ ...query, ...patch }), { replace });
  };

  const cinemasQuery = useListCinemas({ limit: 100 });
  const cinemas = cinemasQuery.data?.data ?? [];
  const roomsQuery = useListRooms(
    effectiveCinemaId ?? '',
    { status: 'active', limit: 100 },
    { query: { enabled: !!effectiveCinemaId } },
  );
  const rooms = roomsQuery.data?.data ?? [];

  const listQuery = useListShowtimes(apiParams, {
    query: { placeholderData: keepPreviousData, enabled: !timeline },
  });
  const page = listQuery.data;
  const currentCinema =
    cinemas.find((c) => c.id === (pending[0]?.cinemaId ?? effectiveCinemaId)) ??
    (user?.role === 'admin' && !effectiveCinemaId ? cinemas[0] : undefined);

  // Bulk actions must show what will really be sent after a selected row was edited.
  const [seenPage, setSeenPage] = useState(page);
  if (page !== seenPage) {
    setSeenPage(page);
    setSelected(selected.map((s) => page?.data.find((row) => row.id === s.id) ?? s));
  }

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      pending.length > 0 && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!pending.length) return;
    const handler = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [pending.length]);

  // A saved roomId that no longer exists in the cinema is dropped from the URL.
  useEffect(() => {
    if (
      effectiveCinemaId &&
      roomsQuery.isSuccess &&
      query.roomId &&
      !rooms.some((r) => r.id === query.roomId)
    ) {
      update({ roomId: undefined });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveCinemaId, roomsQuery.isSuccess, rooms, query.roomId]);

  // An out-of-range page (e.g. deleting the last row) is replaced with the last valid one.
  useEffect(() => {
    if (
      !timeline &&
      page !== undefined &&
      !listQuery.isPlaceholderData &&
      query.page > Math.max(1, page.meta.totalPages)
    ) {
      update({ page: Math.max(1, page.meta.totalPages) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, page, timeline]);

  const invalidate = () => {
    setSelected([]);
    void queryClient.invalidateQueries({ queryKey: getListShowtimesQueryKey() });
    if (action && 'showtime' in action) {
      void queryClient.invalidateQueries({
        queryKey: getGetShowtimeQueryKey(action.showtime.id),
      });
      void queryClient.invalidateQueries({
        queryKey: getPreviewShowtimePricesQueryKey(action.showtime.id),
      });
    }
  };

  const publishMutation = usePublishShowtime({
    mutation: {
      onSuccess: (res) => {
        toast.success(
          res.data.salesOpenAt
            ? t('Screening published. Sales open at {{salesOpenAt}}', {
                salesOpenAt: formatScreeningDateTime(res.data.salesOpenAt),
              })
            : t('Screening published'),
        );
        invalidate();
      },
    },
  });
  const deleteMutation = useDeleteShowtime({
    mutation: {
      onSuccess: () => {
        toast.success(t('Draft screening deleted'));
        invalidate();
      },
    },
  });

  const confirmPending = async () => {
    if (!action) return;
    try {
      if (action.kind === 'publish') {
        if (!availableActions(action.showtime).includes('publish')) {
          toast.error(t('This screening can no longer be published. Check its start time.'));
          invalidate();
          return;
        }
        await publishMutation.mutateAsync({ id: action.showtime.id });
      } else if (action.kind === 'delete') {
        await deleteMutation.mutateAsync({ id: action.showtime.id });
      }
    } catch (error) {
      toast.error(getErrorMessage(error));
      throw error;
    }
  };

  const hasFilters = !!query.status || !!query.cinemaId || !!query.roomId || query.clamped;

  const returnTo = `${location.pathname}${location.search}`;

  const columns = useMemo<ColumnDef<ShowtimeSchedule>[]>(
    () => [
      {
        id: 'start',
        accessorKey: 'startAt',
        header: t('Start'),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="min-w-24 whitespace-nowrap">
            <div className="text-sm font-semibold">{formatDate(row.original.startAt)}</div>
            <div className="text-xs text-muted-foreground">{formatTime(row.original.startAt)}</div>
            {toVnDate(row.original.startAt) !== row.original.showDate && (
              <div className="text-xs text-muted-foreground">
                {t('Business day {{showDate}}', { showDate: formatDate(row.original.showDate) })}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'movie',
        accessorFn: (s) => s.movie.title,
        header: t('Movie'),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="min-w-36 max-w-64">
            <div className="truncate text-sm font-medium">{row.original.movie.title}</div>
            <div className="truncate text-xs text-muted-foreground">
              {formatScreeningVersion(row.original.version)}
            </div>
          </div>
        ),
      },
      {
        id: 'room',
        header: t('Cinema · Room'),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="min-w-32">
            <div className="truncate text-sm">
              {row.original.cinema.name} · {row.original.room.name}
            </div>
            <div className="text-xs text-muted-foreground">
              {t('Layout v{{layoutVersion}}', { layoutVersion: row.original.layoutVersion })}
            </div>
          </div>
        ),
      },
      {
        id: 'status',
        header: t('Status'),
        enableSorting: false,
        cell: ({ row }) => <StatusBadge showtime={row.original} />,
      },
      {
        id: 'sales',
        header: t('Sales'),
        enableSorting: false,
        cell: ({ row }) => <SalesCell showtime={row.original} />,
      },
      {
        id: 'actions',
        enableSorting: false,
        cell: ({ row }) => {
          const st = row.original;
          const actions = canManage ? availableActions(st) : [];
          return (
            <div className="flex items-center justify-end gap-1">
              <Button asChild variant="ghost" size="sm">
                <Link to={`/admin/showtimes/${st.id}`} state={{ returnTo }}>
                  {t('Details')}
                </Link>
              </Button>
              {actions.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t('Actions for {{title}} {{startAt}}', {
                        title: st.movie.title,
                        startAt: formatTime(st.startAt),
                      })}
                    >
                      <EllipsisIcon className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {actions.map((kind) => (
                      <DropdownMenuItem
                        key={kind}
                        variant={kind === 'delete' || kind === 'cancel' ? 'destructive' : undefined}
                        onSelect={() => setAction({ kind, showtime: st })}
                      >
                        {t(ACTION_LABELS[kind])}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          );
        },
      },
    ],
    [canManage, returnTo, t],
  );

  const filtersRow = (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="st-from" className="text-xs">
          {t('From')}
        </Label>
        <Input
          id="st-from"
          type="date"
          value={query.from}
          onChange={(e) => e.target.value && update({ from: e.target.value, page: 1 })}
          className="w-40"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="st-to" className="text-xs">
          {t('To')}
        </Label>
        <Input
          id="st-to"
          type="date"
          value={query.to}
          onChange={(e) => e.target.value && update({ to: e.target.value, page: 1 })}
          className="w-40"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="st-cinema" className="text-xs">
          {t('Cinema')}
        </Label>
        <Select
          value={effectiveCinemaId ?? ALL}
          onValueChange={(v) =>
            update({ cinemaId: v === ALL ? undefined : v, roomId: undefined, page: 1 })
          }
          disabled={!!lockedCinemaId}
        >
          <SelectTrigger id="st-cinema" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {!lockedCinemaId && <SelectItem value={ALL}>{t('All cinemas')}</SelectItem>}
            {cinemas.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="st-room" className="text-xs">
          {t('Room')}
        </Label>
        <Select
          value={query.roomId ?? ALL}
          onValueChange={(v) => update({ roomId: v === ALL ? undefined : v, page: 1 })}
          disabled={!effectiveCinemaId}
        >
          <SelectTrigger id="st-room" className="w-40">
            <SelectValue placeholder={effectiveCinemaId ? t('All rooms') : t('Pick a cinema')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('All rooms')}</SelectItem>
            {rooms.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="st-status" className="text-xs">
          {t('Status')}
        </Label>
        <Select
          value={query.status ?? ALL}
          onValueChange={(v) =>
            update({ status: v === ALL ? undefined : (v as ListShowtimesStatus), page: 1 })
          }
        >
          <SelectTrigger id="st-status" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('All')}</SelectItem>
            {Object.values(ListShowtimesStatus).map((s) => (
              <SelectItem key={s} value={s}>
                {t(STATUS_STYLES[s].label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            update({
              from: defaultRange().from,
              to: defaultRange().to,
              cinemaId: undefined,
              roomId: undefined,
              status: undefined,
              page: 1,
            })
          }
        >
          {t('Clear filters')}
        </Button>
      )}
    </div>
  );

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-extrabold tracking-tight">{t('Showtimes')}</h1>
        <div className="ml-auto flex rounded-lg border border-border bg-panel p-1">
          <Button
            size="sm"
            variant={!timeline ? 'secondary' : 'ghost'}
            aria-pressed={!timeline}
            disabled={!!pending.length}
            onClick={() => update({ timeline: false })}
          >
            {t('List')}
          </Button>
          <Button
            size="sm"
            variant={timeline ? 'secondary' : 'ghost'}
            aria-pressed={timeline}
            onClick={() => update({ timeline: true })}
          >
            {t('Timeline')}
          </Button>
        </div>
        {canManage && !timeline && (
          <Button onClick={() => setCreateOpen(true)}>
            <PlusIcon className="size-4" aria-hidden="true" />
            {t('New screening')}
          </Button>
        )}
      </div>

      {!canManage && (
        <p className="text-sm text-muted-foreground">
          {t('You have read-only access to showtimes.')}
        </p>
      )}
      {timeline ? (
        <>
          {currentCinema ? (
            <>
              <label className="flex flex-wrap items-center gap-3 text-sm">
                {t('Cinema')}
                <select
                  className={selectStyle}
                  value={currentCinema.id}
                  disabled={!!lockedCinemaId || !!pending.length}
                  onChange={(e) => update({ cinemaId: e.target.value, roomId: undefined, page: 1 })}
                >
                  {cinemas
                    .filter((c) => !lockedCinemaId || c.id === lockedCinemaId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <WeeklySchedule
                key={currentCinema.id}
                cinema={currentCinema}
                manage={bulk}
                complete={complete}
                selected={selected}
                toggle={toggle}
                clear={() => setSelected([])}
                pending={pending}
                setPending={setPending}
              />
            </>
          ) : (
            <p>{cinemasQuery.isLoading ? t('Loading cinemas…') : t('No cinema available.')}</p>
          )}
        </>
      ) : (
        <>
          {query.clamped === 'order' && (
            <p className="text-xs text-muted-foreground">
              {t('The end date was before the start date, so it was set to the start date.')}
            </p>
          )}
          {query.clamped === 'range' && (
            <p className="text-xs text-muted-foreground">
              {t('The date range was adjusted to at most 31 days.')}
            </p>
          )}
          {filtersRow}
          {bulk && !listQuery.isPlaceholderData && !listQuery.isError && (
            <SelectionBar
              rows={page?.data ?? []}
              selected={selected}
              toggle={toggle}
              review={setBatch}
            />
          )}

          <DataTable
            className="overflow-x-auto [&_td]:px-2 [&_th]:px-2"
            columns={
              bulk
                ? [
                    {
                      id: 'select',
                      header: '',
                      enableSorting: false,
                      cell: ({ row }) => (
                        <input
                          type="checkbox"
                          className="size-4 accent-amber-300"
                          disabled={listQuery.isPlaceholderData}
                          aria-label={t('Select {{title}} {{name}} {{startAt}}', {
                            title: row.original.movie.title,
                            name: row.original.room.name,
                            startAt: formatScreeningDateTime(row.original.startAt),
                          })}
                          checked={selected.some((s) => s.id === row.original.id)}
                          onChange={() => toggle([row.original])}
                        />
                      ),
                    },
                    ...columns,
                  ]
                : columns
            }
            data={page?.data}
            label={t('Showtimes')}
            isLoading={listQuery.isLoading}
            error={listQuery.error}
            onRetry={() => void listQuery.refetch()}
            emptyMessage={
              hasFilters
                ? t('No screenings match your filters.')
                : t('No screenings in this date range.')
            }
            pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
            onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
            rowCount={page?.meta.total ?? 0}
            getRowId={(row) => row.id}
          />
          {batch && bulk && (
            <BatchReview
              action={batch}
              rows={selected}
              saved={[]}
              close={() => setBatch(null)}
              remove={toggle}
              reload={async () => {
                const fresh = await allPages((page) =>
                  listShowtimes({ ...apiParams, page, limit: 100 }),
                );
                await listQuery.refetch({ throwOnError: true });
                return fresh;
              }}
              complete={complete}
            />
          )}
        </>
      )}

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open) blocker.reset?.();
        }}
        variant="destructive"
        title={t('Discard unsaved screenings?')}
        description={t('They have not been created yet. Leaving now discards them.')}
        confirmLabel={t('Discard screenings')}
        onConfirm={() => blocker.proceed?.()}
      />
      <ShowtimeFormDialog open={createOpen} onOpenChange={setCreateOpen} />

      {action?.kind === 'edit' && (
        <ShowtimeFormDialog
          open
          showtime={action.showtime}
          movieTitle={action.showtime.movie.title}
          onOpenChange={(o) => {
            if (!o) setAction(null);
          }}
        />
      )}
      {action?.kind === 'salesWindow' && (
        <SalesWindowDialog
          open
          showtime={action.showtime}
          onOpenChange={(o) => {
            if (!o) setAction(null);
          }}
        />
      )}
      {action?.kind === 'cancel' && (
        <CancelShowtimeDialog
          open
          showtime={action.showtime}
          onOpenChange={(o) => {
            if (!o) setAction(null);
          }}
        />
      )}
      <ConfirmDialog
        open={action?.kind === 'publish' || action?.kind === 'delete'}
        onOpenChange={(o) => {
          if (!o) setAction(null);
        }}
        variant={action?.kind === 'delete' ? 'destructive' : 'default'}
        title={
          action?.kind === 'publish'
            ? t('Publish this screening?')
            : action?.kind === 'delete'
              ? t('Delete this draft screening?')
              : ''
        }
        description={
          action?.kind === 'publish'
            ? action.showtime.salesOpenAt
              ? t('Sales open at {{salesOpenAt}}.', {
                  salesOpenAt: formatScreeningDateTime(action.showtime.salesOpenAt),
                })
              : t(
                  'No sales opening is set. The server applies its default (05:00 three days before the business date).',
                )
            : t('This cannot be undone.')
        }
        confirmLabel={action?.kind === 'publish' ? t('Publish') : t('Delete')}
        onConfirm={confirmPending}
      />
    </div>
  );
}
