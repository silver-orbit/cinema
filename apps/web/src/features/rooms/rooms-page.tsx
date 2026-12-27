import { can, EXPERIENCES } from '@repo/contracts';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeftIcon, EllipsisIcon, OctagonXIcon, PlusIcon, XIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { getGetCinemaQueryKey, useGetCinema } from '@/api/generated/endpoints/cinemas/cinemas';
import {
  getGetRoomQueryKey,
  getListRoomsQueryKey,
  useDeleteRoom,
  useListRooms,
  useUpdateRoom,
} from '@/api/generated/endpoints/rooms/rooms';
import {
  CinemaAdminStatus,
  ErrorCode,
  RoomStatus,
  type ListRoomsStatus,
  type Room,
  type UpdateRoomRequestStatus,
} from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { isUuid } from '@/features/cinemas/cinema.schema';
import { CinemaStatusBadge } from '@/features/cinemas/cinema-status-badge';
import { RoomFormDialog } from '@/features/rooms/room-form-dialog';
import { RoomLayoutPreviewSheet } from '@/features/rooms/room-layout-preview-sheet';
import {
  PAGE_SIZE,
  parseRoomsParams,
  serializeRoomsParams,
  toListRoomsParams,
} from '@/features/rooms/rooms.search';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

const ALL = '__all__';
const ANY3D = '__any__';

const ROOM_STATUS_STYLES: Record<Room['status'], { label: string; className: string }> = {
  [RoomStatus.draft]: {
    label: tKey('Draft', 'admin'),
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  [RoomStatus.active]: {
    label: tKey('Active', 'admin'),
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  [RoomStatus.inactive]: {
    label: tKey('Inactive', 'admin'),
    className: 'border-orange-500/30 bg-orange-500/15 text-orange-300',
  },
  [RoomStatus.closed]: {
    label: tKey('Closed', 'admin'),
    className: 'border-border bg-white/5 text-muted-foreground',
  },
};

function RoomStatusBadge({ status }: { status: Room['status'] }) {
  const { t } = useTranslation('admin');
  const cfg = ROOM_STATUS_STYLES[status];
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
}

/** Allowed status transitions on the API. */
const STATUS_ACTIONS: Partial<
  Record<Room['status'], { next: UpdateRoomRequestStatus; label: string; permanent?: boolean }[]>
> = {
  [RoomStatus.draft]: [{ next: 'active', label: tKey('Activate', 'admin') }],
  [RoomStatus.active]: [{ next: 'inactive', label: tKey('Deactivate', 'admin') }],
  [RoomStatus.inactive]: [
    { next: 'active', label: tKey('Activate', 'admin') },
    { next: 'closed', label: tKey('Close', 'admin'), permanent: true },
  ],
};

export function RoomsPage() {
  const { t } = useTranslation('admin');
  const { id } = useParams();
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseRoomsParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListRoomsParams(query), [query]);
  const hasManagePermission = !!user && can(user.role, 'rooms:manage');
  const canReadLayouts = !!user && can(user.role, 'layouts:read');

  const [searchInput, setSearchInput] = useState(query.q ?? '');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Room | undefined>(undefined);
  const [previewRoom, setPreviewRoom] = useState<Room | undefined>(undefined);
  const [pendingAction, setPendingAction] = useState<
    | { kind: 'status'; room: Room; next: UpdateRoomRequestStatus; label: string }
    | { kind: 'delete'; room: Room }
    | null
  >(null);
  const [actionError, setActionError] = useState<ReactNode | null>(null);

  const update = (patch: Partial<typeof query>, replace = true) => {
    const merged = { ...query, ...patch };
    setSearchParams(serializeRoomsParams(merged), { replace });
  };

  // Debounced search input merges into the URL without dropping filter changes.
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      const latest = parseRoomsParams(searchParamsRef.current);
      if (trimmed === (latest.q ?? '')) return;
      setSearchParams(serializeRoomsParams({ ...latest, q: trimmed || undefined, page: 1 }), {
        replace: true,
      });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // External URL changes (Back/Forward, Clear filters) sync back into the input.
  const [lastQ, setLastQ] = useState(query.q ?? '');
  if ((query.q ?? '') !== lastQ) {
    setLastQ(query.q ?? '');
    if (searchInput.trim() !== (query.q ?? '')) setSearchInput(query.q ?? '');
  }

  const validId = isUuid(id);
  const cinemaQuery = useGetCinema(validId ? id! : '', { query: { enabled: validId } });
  const cinema = cinemaQuery.data?.data;
  const cinemaClosed = cinema?.status === CinemaAdminStatus.closed;
  const canManage = hasManagePermission && cinemaQuery.isSuccess && !!cinema && !cinemaClosed;

  const isNotFound =
    !validId ||
    (cinemaQuery.error instanceof ApiError &&
      (cinemaQuery.error.status === 404 || cinemaQuery.error.code === ErrorCode.CINEMANOT_FOUND));

  const listQuery = useListRooms(validId ? id! : '', apiParams, {
    query: { enabled: validId && cinemaQuery.isSuccess, placeholderData: keepPreviousData },
  });
  const page = listQuery.data;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: getListRoomsQueryKey(validId ? id! : '') });
    void queryClient.invalidateQueries({ queryKey: getGetCinemaQueryKey(validId ? id! : '') });
  };

  const statusMutation = useUpdateRoom({
    mutation: {
      onSuccess: (res) => {
        toast.success(
          t('Room {{code}} is now {{status}}', {
            code: res.data.code,
            status: t(ROOM_STATUS_STYLES[res.data.status].label).toLowerCase(),
          }),
        );
        invalidate();
      },
    },
  });
  const deleteMutation = useDeleteRoom({
    mutation: {
      onSuccess: () => {
        toast.success(t('Room deleted'));
        invalidate();
      },
    },
  });

  const handleActionError = (room: Room, error: unknown) => {
    if (
      error instanceof ApiError &&
      (error.code === ErrorCode.ROOMNOT_FOUND || error.code === ErrorCode.CINEMANOT_FOUND)
    ) {
      toast.error(getErrorMessage(error));
      invalidate();
      return;
    }
    if (error instanceof ApiError && error.code === ErrorCode.ROOMNO_PUBLISHED_LAYOUT) {
      setActionError(
        <>
          {t('Publish a seat layout before activating this room.')}{' '}
          <Link to={`/admin/rooms/${room.id}/layout`} className="underline">
            {t('Open the layout editor')}
          </Link>
        </>,
      );
      return;
    }
    setActionError(getErrorMessage(error));
  };

  const startAction = useCallback((a: NonNullable<typeof pendingAction>) => {
    setActionError(null);
    setPendingAction(a);
  }, []);

  const confirmAction = async () => {
    if (!canManage || !pendingAction) return;
    setActionError(null);
    try {
      if (pendingAction.kind === 'delete') {
        await deleteMutation.mutateAsync({ id: pendingAction.room.id });
      } else {
        await statusMutation.mutateAsync({
          id: pendingAction.room.id,
          data: { status: pendingAction.next },
        });
        void queryClient.invalidateQueries({
          queryKey: getGetRoomQueryKey(pendingAction.room.id),
        });
      }
    } catch (error) {
      handleActionError(pendingAction.room, error);
    }
    // Resolve in all cases so the dialog closes; handled errors were already surfaced.
  };

  // An out-of-range page (e.g. deleting the last row) is replaced with the last valid one.
  useEffect(() => {
    if (
      page !== undefined &&
      !listQuery.isPlaceholderData &&
      query.page > Math.max(1, page.meta.totalPages)
    ) {
      update({ page: Math.max(1, page.meta.totalPages) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, page]);

  const hasFilters =
    !!query.q || !!query.status || !!query.experience || query.supports3D !== undefined;

  const columns = useMemo<ColumnDef<Room>[]>(() => {
    const cols: ColumnDef<Room>[] = [
      {
        accessorKey: 'code',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Room')} />,
        cell: ({ row }) => (
          <div className="min-w-24">
            <span className="font-mono text-xs font-semibold">{row.original.code}</span>
            <div className="text-xs text-muted-foreground">{row.original.name}</div>
          </div>
        ),
      },
      {
        id: 'formats',
        accessorFn: (r) => r.experiences.join(' ') + (r.supports3D ? ' 3D' : ''),
        header: t('Formats'),
        cell: ({ row }) => (
          <div className="flex max-w-36 flex-wrap gap-1">
            {row.original.experiences.map((x) => (
              <span
                key={x}
                className="rounded-full border border-white/10 bg-surface-2 px-2 py-0.5 text-[11px]"
              >
                {x}
              </span>
            ))}
            {row.original.supports3D && (
              <span className="rounded-full border border-primary/30 bg-primary/15 px-2 py-0.5 text-[11px] text-primary">
                3D
              </span>
            )}
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Status')} />,
        cell: ({ row }) => (
          <div>
            <RoomStatusBadge status={row.original.status} />
            {!row.original.sellable && (
              <div className="mt-0.5 text-xs text-muted-foreground">{t('Not sellable')}</div>
            )}
          </div>
        ),
      },
      {
        id: 'seats',
        accessorFn: (r) => r.publishedLayout?.seatCount ?? -1,
        header: t('Seats'),
        cell: ({ row }) =>
          row.original.publishedLayout ? (
            <div className="text-sm whitespace-nowrap">
              {t('Active seats {{seats}}', { seats: row.original.publishedLayout.seatCount })}
              <div className="text-xs text-muted-foreground">
                {t('Capacity {{capacity}} · Layout v{{version}}', {
                  capacity: row.original.publishedLayout.capacity,
                  version: row.original.publishedLayout.version,
                })}
              </div>
            </div>
          ) : (
            <span className="text-muted-foreground">{t('No published layout')}</span>
          ),
      },
      {
        accessorKey: 'createdAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Created')} />,
        cell: ({ row }) => formatDate(row.original.createdAt),
      },
    ];

    cols.push({
      id: 'actions',
      enableSorting: false,
      cell: ({ row }) => {
        const r = row.original;
        const closed = r.status === RoomStatus.closed;
        const actions = STATUS_ACTIONS[r.status] ?? [];
        return (
          <div className="flex items-center justify-end gap-1">
            {canReadLayouts && (
              <Button asChild variant="ghost" size="sm">
                <Link
                  to={`/admin/rooms/${r.id}/layout`}
                  aria-label={
                    canManage
                      ? t('Edit seat layout for {{code}}', { code: r.code })
                      : t('View seat layout for {{code}}', { code: r.code })
                  }
                >
                  {canManage ? t('Edit layout') : t('View layout')}
                </Link>
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('Actions for {{code}}', { code: r.code })}
                >
                  <EllipsisIcon className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {canReadLayouts && (
                  <DropdownMenuItem onSelect={() => setPreviewRoom(r)}>
                    {t('Layout versions')}
                  </DropdownMenuItem>
                )}
                {canManage && !closed && (
                  <DropdownMenuItem
                    onSelect={() => {
                      setEditing(r);
                      setDialogOpen(true);
                    }}
                  >
                    {t('Edit')}
                  </DropdownMenuItem>
                )}
                {canManage &&
                  actions.map((a) => (
                    <DropdownMenuItem
                      key={a.next}
                      onSelect={() =>
                        startAction({ kind: 'status', room: r, next: a.next, label: a.label })
                      }
                    >
                      {t(a.label)}
                    </DropdownMenuItem>
                  ))}
                {canManage && r.status === RoomStatus.draft && (
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => startAction({ kind: 'delete', room: r })}
                  >
                    {t('Delete')}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      },
    });
    return cols;
  }, [canManage, canReadLayouts, startAction, t]);

  const filtersRow = (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="rooms-search" className="text-xs">
          {t('Search')}
        </Label>
        <Input
          id="rooms-search"
          placeholder={t('Code or name…')}
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="w-56"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rooms-status" className="text-xs">
          {t('Status')}
        </Label>
        <Select
          value={query.status ?? ALL}
          onValueChange={(v) =>
            update({ status: v === ALL ? undefined : (v as ListRoomsStatus), page: 1 })
          }
        >
          <SelectTrigger id="rooms-status" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('All')}</SelectItem>
            {Object.values(RoomStatus).map((s) => (
              <SelectItem key={s} value={s}>
                {t(ROOM_STATUS_STYLES[s].label)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rooms-experience" className="text-xs">
          {t('Experience')}
        </Label>
        <Select
          value={query.experience ?? ALL}
          onValueChange={(v) =>
            update({ experience: v === ALL ? undefined : (v as typeof query.experience), page: 1 })
          }
        >
          <SelectTrigger id="rooms-experience" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('All')}</SelectItem>
            {EXPERIENCES.map((x) => (
              <SelectItem key={x} value={x}>
                {x}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="rooms-3d" className="text-xs">
          {t('3D support')}
        </Label>
        <Select
          value={query.supports3D === undefined ? ANY3D : String(query.supports3D)}
          onValueChange={(v) =>
            update({
              supports3D: v === ANY3D ? undefined : v === 'true',
              page: 1,
            })
          }
        >
          <SelectTrigger id="rooms-3d" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY3D}>{t('Any')}</SelectItem>
            <SelectItem value="true">{t('3D only')}</SelectItem>
            <SelectItem value="false">{t('Non-3D only')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            update({
              q: undefined,
              status: undefined,
              experience: undefined,
              supports3D: undefined,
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
            <Link to={`/admin/cinemas/${id}`}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              {t('Back to cinema')}
            </Link>
          </Button>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-extrabold tracking-tight">
              {cinema ? t('Rooms · {{name}}', { name: cinema.name }) : t('Rooms')}
            </h1>
            {cinema && <CinemaStatusBadge status={cinema.status} />}
          </div>
        </div>
        {canManage && (
          <Button
            onClick={() => {
              setEditing(undefined);
              setDialogOpen(true);
            }}
          >
            <PlusIcon className="size-4" aria-hidden="true" />
            {t('Add room')}
          </Button>
        )}
      </div>

      {isNotFound ? (
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <h2 className="text-lg font-bold text-foreground">{t('Cinema not found')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('This cinema does not exist or is outside your assigned scope.')}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/admin/cinemas">{t('Return to cinemas')}</Link>
          </Button>
        </div>
      ) : cinemaQuery.isPending ? (
        <div role="status" aria-busy="true" aria-label={t('Loading cinema')} className="space-y-4">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : cinemaQuery.isError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(cinemaQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={cinemaQuery.isFetching}
              onClick={() => void cinemaQuery.refetch()}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {cinemaClosed && (
            <Alert>
              <AlertDescription>
                {t('This cinema is closed. Rooms are read-only.')}
              </AlertDescription>
            </Alert>
          )}
          {!hasManagePermission && !cinemaClosed && (
            <p className="text-sm text-muted-foreground">
              {t('You have read-only access to rooms.')}
            </p>
          )}
          {filtersRow}
          {actionError && (
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertDescription className="flex items-center justify-between gap-3 text-error">
                <span>{actionError}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('Dismiss error')}
                  className="size-7 shrink-0"
                  onClick={() => setActionError(null)}
                >
                  <XIcon className="size-4" />
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <DataTable
            className="overflow-x-auto [&_td]:px-2 [&_th]:px-2"
            columns={columns}
            data={page?.data}
            label={t('Rooms')}
            isLoading={listQuery.isLoading}
            error={listQuery.error}
            onRetry={() => void listQuery.refetch()}
            emptyMessage={
              hasFilters
                ? t('No rooms match your filters.')
                : canManage
                  ? t('No rooms yet. Add the first room to set up screenings.')
                  : t('No rooms yet.')
            }
            pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
            onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
            rowCount={page?.meta.total ?? 0}
            getRowId={(row) => row.id}
            sorting={[{ id: query.sort.id, desc: query.sort.desc }]}
            onSortingChange={(sorting) => {
              const s = sorting[0];
              if (s && (s.id === 'code' || s.id === 'name' || s.id === 'createdAt')) {
                update({ sort: { id: s.id, desc: s.desc }, page: 1 });
              }
            }}
          />
        </>
      )}

      {validId && (
        <>
          <RoomFormDialog
            open={canManage && dialogOpen}
            onOpenChange={setDialogOpen}
            cinemaId={id!}
            room={editing}
          />
          {previewRoom && (
            <RoomLayoutPreviewSheet
              room={previewRoom}
              open
              onOpenChange={(open) => {
                if (!open) setPreviewRoom(undefined);
              }}
            />
          )}
          <ConfirmDialog
            open={canManage && pendingAction !== null}
            onOpenChange={(open) => {
              if (!open) setPendingAction(null);
            }}
            variant={
              pendingAction?.kind === 'delete' ||
              (pendingAction?.kind === 'status' && pendingAction.next === 'closed')
                ? 'destructive'
                : 'default'
            }
            title={
              pendingAction?.kind === 'delete'
                ? t('Delete room {{code}}?', { code: pendingAction.room.code })
                : pendingAction?.kind === 'status'
                  ? t('{{label}} room {{code}}?', {
                      label: t(pendingAction.label),
                      code: pendingAction.room.code,
                    })
                  : ''
            }
            description={
              pendingAction?.kind === 'delete'
                ? t(
                    'This cannot be undone. Only draft rooms without referenced layouts or screenings can be deleted.',
                  )
                : pendingAction?.kind === 'status' && pendingAction.next === 'closed'
                  ? t('Closing is permanent. The room cannot be reopened.')
                  : pendingAction?.kind === 'status' && pendingAction.next === 'active'
                    ? t('Activating requires a published seat layout with active seats.')
                    : t('Running or upcoming screenings may keep this room active.')
            }
            confirmLabel={
              pendingAction?.kind === 'delete'
                ? t('Delete')
                : pendingAction?.kind === 'status'
                  ? pendingAction.label
                  : t('Confirm')
            }
            onConfirm={confirmAction}
          />
        </>
      )}
    </div>
  );
}
