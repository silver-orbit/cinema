import { can } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBlocker, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetLayoutDraftQueryKey,
  getGetLayoutDraftQueryOptions,
  getGetRoomLayoutQueryOptions,
  getGetRoomQueryKey,
  getGetRoomQueryOptions,
  getListRoomLayoutsQueryKey,
  useGetLayoutDraft,
  useGetRoom,
  useGetRoomLayout,
  useListSeatTypes,
  usePublishLayoutDraft,
  useSaveLayoutDraft,
} from '@/api/generated/endpoints';
import { ErrorCode, type RoomLayout } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PageLoading } from '@/components/page-loading';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useSession } from '@/features/auth/session';
import { LayoutEditorGrid, type SeatMeta } from '@/features/room-layouts/layout-editor-grid';
import {
  applyBrush,
  previewResize,
  seatTypeClasses,
  serialize,
  snapshot,
  type Brush,
  type Cell,
  type Grid,
  type Seat,
} from '@/features/room-layouts/layout-grid';
import { cn } from '@/lib/cn';

type Baseline = {
  kind: 'draft' | 'published' | 'new';
  expectedDraftId: string | null;
  expectedUpdatedAt: string | null;
  version: number;
  grid: Grid;
  seats: Seat[];
  seatMeta: Map<string, SeatMeta>;
};

function toSeats(layout: RoomLayout): { seats: Seat[]; meta: Map<string, SeatMeta> } {
  const meta = new Map<string, SeatMeta>();
  const seats: Seat[] = [];
  for (const s of layout.seats ?? []) {
    seats.push({ x: s.x, y: s.y, seatTypeCode: s.seatTypeCode, width: s.width });
    meta.set(`${s.y}:${s.x}`, {
      seatCode: s.seatCode,
      rowLabel: s.rowLabel,
      columnNumber: s.columnNumber,
      seatTypeCode: s.seatTypeCode,
      width: s.width,
    });
  }
  return { seats, meta };
}

function baselineFromLayout(kind: 'draft' | 'published', layout: RoomLayout): Baseline {
  const { seats, meta } = toSeats(layout);
  return {
    kind,
    expectedDraftId: kind === 'draft' ? layout.id : null,
    expectedUpdatedAt: kind === 'draft' ? layout.updatedAt : null,
    version: layout.version,
    grid: { rows: layout.gridRows, cols: layout.gridCols },
    seats,
    seatMeta: meta,
  };
}

const NEW_GRID: Grid = { rows: 8, cols: 12 };

const newBaseline = (): Baseline => ({
  kind: 'new',
  expectedDraftId: null,
  expectedUpdatedAt: null,
  version: 0,
  grid: NEW_GRID,
  seats: [],
  seatMeta: new Map(),
});

export function LayoutEditorPage() {
  const { t } = useTranslation('admin');
  const { roomId = '' } = useParams();
  const { user } = useSession();
  const canManage = !!user && can(user.role, 'layouts:manage');
  const queryClient = useQueryClient();

  const roomQuery = useGetRoom(roomId);
  // The draft endpoint is admin-only (layouts:manage); staff/manager read the
  // published layout instead.
  const draftQuery = useGetLayoutDraft(roomId, { query: { enabled: canManage } });
  const seatTypesQuery = useListSeatTypes({ limit: 100 });

  const draft = canManage ? draftQuery.data?.data.draft : null;
  const publishedLayoutId = roomQuery.data?.data.publishedLayout?.layoutId;
  const draftResolved = !canManage || draftQuery.data !== undefined;
  const needPublished = draftResolved && !draft && !!publishedLayoutId;
  const publishedQuery = useGetRoomLayout(publishedLayoutId ?? '', {
    query: { enabled: needPublished },
  });

  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [adoptedKey, setAdoptedKey] = useState<string | null>(null);
  const [grid, setGrid] = useState<Grid>(NEW_GRID);
  const [seats, setSeats] = useState<Seat[]>([]);
  const [brush, setBrush] = useState<Brush>({ kind: 'aisle' });
  const [alertMessage, setAlertMessage] = useState<string | null>(null);
  const [changedConflict, setChangedConflict] = useState(false);
  const [invalidSeat, setInvalidSeat] = useState<Cell | null>(null);
  const [invalidMessage, setInvalidMessage] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [resizeInput, setResizeInput] = useState({ rows: '', cols: '' });
  const [resizeError, setResizeError] = useState<string | null>(null);
  const [resizeConfirm, setResizeConfirm] = useState<{ next: Grid; removed: number } | null>(null);
  const [publishConfirm, setPublishConfirm] = useState(false);
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [reloading, setReloading] = useState(false);
  const lastSent = useRef<{ x: number; y: number; seatTypeCode: string }[]>([]);

  // Resolve the initial baseline once the needed data is in (draft, then published, then a new grid).
  const publishedLayout = publishedQuery.data?.data;
  const source: { key: string; make: () => Baseline } | null = draft
    ? {
        key: `draft:${draft.id}:${draft.updatedAt}`,
        make: () => baselineFromLayout('draft', draft),
      }
    : needPublished && publishedLayout
      ? {
          key: `pub:${publishedLayout.id}:${publishedLayout.updatedAt}`,
          make: () => baselineFromLayout('published', publishedLayout),
        }
      : // 'new' needs the room too: before it loads, publishedLayoutId is unknown
        // and an empty grid would be adopted prematurely.
        draftResolved && roomQuery.data !== undefined && !publishedLayoutId
        ? { key: 'new', make: newBaseline }
        : null;

  const dirty =
    baseline !== null && snapshot(grid, seats) !== snapshot(baseline.grid, baseline.seats);

  const blocker = useBlocker(canManage && dirty);
  if (blocker.state === 'blocked' && !leaveConfirm) setLeaveConfirm(true);
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const seatTypes = seatTypesQuery.data?.data ?? [];

  const invalidateLists = () => {
    void queryClient.invalidateQueries({ queryKey: getGetLayoutDraftQueryKey(roomId) });
    void queryClient.invalidateQueries({ queryKey: getGetRoomQueryKey(roomId) });
    void queryClient.invalidateQueries({ queryKey: getListRoomLayoutsQueryKey(roomId) });
  };

  // Hook-level onSuccess still runs if the editor unmounts mid-request; mutate()
  // callbacks would be dropped and leave caches stale. Only component-state
  // updates (adoptBaseline) stay in mutate().
  const saveMutation = useSaveLayoutDraft({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetLayoutDraftQueryKey(roomId), {
          success: true,
          data: { draft: response.data },
          message: response.message,
          timestamp: response.timestamp,
        });
        void queryClient.invalidateQueries({ queryKey: getGetRoomQueryKey(roomId) });
        toast.success(t('Layout saved'));
      },
    },
  });
  const publishMutation = usePublishLayoutDraft({
    mutation: {
      onSuccess: () => {
        toast.success(t('Layout published'));
        // The draft refetches as null, so the render-phase adoption re-initialises
        // from the newly published layout once it loads.
        invalidateLists();
      },
    },
  });
  const pending = saveMutation.isPending || publishMutation.isPending;
  const roomClosed = roomQuery.data?.data.status === 'closed';
  const editable = canManage && !closed && !roomClosed && !pending;

  const adopt = (next: Baseline, key: string) => {
    setAdoptedKey(key);
    setBaseline(next);
    setGrid(next.grid);
    setSeats(next.seats);
    setResizeInput({ rows: String(next.grid.rows), cols: String(next.grid.cols) });
    setInvalidSeat(null);
    setInvalidMessage(null);
    setAlertMessage(null);
    setChangedConflict(false);
    setClosed(false);
  };

  const adoptBaseline = (kind: 'draft' | 'published', layout: RoomLayout) =>
    adopt(
      baselineFromLayout(kind, layout),
      `${kind === 'draft' ? 'draft' : 'pub'}:${layout.id}:${layout.updatedAt}`,
    );

  // Query data auto-adopts only as the first baseline; afterwards the baseline
  // changes solely through save/publish/reload so stale refetches can't
  // overwrite local state mid-edit (e.g. room still pointing at an old layout).
  if (source && adoptedKey === null) {
    adopt(source.make(), source.key);
  }

  const handleError = (error: unknown) => {
    if (!(error instanceof ApiError)) {
      setAlertMessage(getErrorMessage(error));
      return;
    }
    switch (error.code) {
      case ErrorCode.LAYOUTINVALID_SEAT: {
        const detail = error.errors[0];
        const match = /seats\.(\d+)/.exec(detail?.field ?? '');
        const sent = match ? lastSent.current[Number(match[1])] : undefined;
        if (sent) {
          setInvalidSeat({ x: sent.x, y: sent.y });
          setInvalidMessage(
            t('Seat at row {{y}}, column {{x}}: {{message}}', {
              y: sent.y + 1,
              x: sent.x + 1,
              message: detail?.message ?? getErrorMessage(error),
            }),
          );
        } else {
          setAlertMessage(detail?.message ?? getErrorMessage(error));
        }
        return;
      }
      case ErrorCode.LAYOUTCHANGED:
        setChangedConflict(true);
        return;
      case ErrorCode.LAYOUTCLOSED:
        setClosed(true);
        setAlertMessage(getErrorMessage(error));
        return;
      default:
        setAlertMessage(getErrorMessage(error));
    }
  };

  const save = () => {
    if (!baseline || !editable) return;
    setInvalidSeat(null);
    setInvalidMessage(null);
    setAlertMessage(null);
    setChangedConflict(false);
    const payload = serialize(seats);
    lastSent.current = payload;
    saveMutation.mutate(
      {
        id: roomId,
        data: {
          expectedDraftId: baseline.expectedDraftId,
          expectedUpdatedAt: baseline.expectedUpdatedAt,
          gridRows: grid.rows,
          gridCols: grid.cols,
          seats: payload,
        },
      },
      {
        onSuccess: (response) => adoptBaseline('draft', response.data),
        onError: handleError,
      },
    );
  };

  const publish = () => {
    if (!baseline?.expectedDraftId || !baseline.expectedUpdatedAt) return;
    publishMutation.mutate(
      {
        id: roomId,
        data: {
          expectedDraftId: baseline.expectedDraftId,
          expectedUpdatedAt: baseline.expectedUpdatedAt,
        },
      },
      // Adopt the published layout returned by the server because refetches can lag
      // behind (room.publishedLayout still points at the previous version).
      {
        onSuccess: (response) => adoptBaseline('published', response.data),
        onError: handleError,
      },
    );
  };

  // Fetch room + draft together, then the published layout they point at, the
  // draft query alone can't tell us whether the conflict left a new published v.
  const reloadFromServer = async () => {
    setReloading(true);
    try {
      const [roomRes, draftRes] = await Promise.all([
        queryClient.fetchQuery({ ...getGetRoomQueryOptions(roomId), staleTime: 0 }),
        canManage
          ? queryClient.fetchQuery({ ...getGetLayoutDraftQueryOptions(roomId), staleTime: 0 })
          : Promise.resolve(null),
      ]);
      const freshDraft = draftRes?.data.draft ?? null;
      if (freshDraft) {
        adoptBaseline('draft', freshDraft);
      } else if (roomRes.data.publishedLayout?.layoutId) {
        const layoutRes = await queryClient.fetchQuery({
          ...getGetRoomLayoutQueryOptions(roomRes.data.publishedLayout.layoutId),
          staleTime: 0,
        });
        adoptBaseline('published', layoutRes.data);
      } else {
        adopt(newBaseline(), 'new');
      }
    } catch (error) {
      // Keep local edits; the alert leaves the Reload button available.
      setAlertMessage(getErrorMessage(error));
    } finally {
      setReloading(false);
    }
  };

  const applyResize = (next: Grid) => {
    setResizeError(null);
    const { removedCount } = previewResize(seats, next);
    if (removedCount > 0) {
      setResizeConfirm({ next, removed: removedCount });
    } else {
      setGrid(next);
    }
  };

  const submitResize = () => {
    if (!editable) return;
    const rows = Math.floor(Number(resizeInput.rows));
    const cols = Math.floor(Number(resizeInput.cols));
    if (!Number.isInteger(rows) || rows < 1 || rows > 30) {
      setResizeError(t('Rows must be a whole number between 1 and 30.'));
      return;
    }
    if (!Number.isInteger(cols) || cols < 1 || cols > 50) {
      setResizeError(t('Columns must be a whole number between 1 and 50.'));
      return;
    }
    applyResize({ rows, cols });
  };

  const handlePaint = (cell: Cell) => {
    setSeats((current) => applyBrush(current, grid, cell, brush));
    setInvalidSeat(null);
    setInvalidMessage(null);
    const what =
      brush.kind === 'seat'
        ? t('{{seatTypeCode}} seat', { seatTypeCode: brush.seatTypeCode })
        : t('aisle');
    setAnnouncement(
      t('{{what}} applied at row {{y}}, column {{x}}', { what, y: cell.y + 1, x: cell.x + 1 }),
    );
  };

  if (roomQuery.isError && roomQuery.error instanceof ApiError && roomQuery.error.status === 404) {
    return (
      <Alert variant="error">
        <OctagonXIcon aria-hidden="true" />
        <AlertDescription className="text-error">
          {t('This room does not exist or was deleted.')}
        </AlertDescription>
      </Alert>
    );
  }

  const loadError =
    roomQuery.error ??
    (canManage ? draftQuery.error : null) ??
    seatTypesQuery.error ??
    (needPublished ? publishedQuery.error : null);
  // A draft can arrive before the room or seat types. Only keep the editor
  // mounted after a failed refresh when all required data is already available.
  const room = roomQuery.data?.data;
  const ready = baseline !== null && room !== undefined && seatTypesQuery.data !== undefined;
  if (loadError && !ready) {
    return (
      <Alert variant="error">
        <OctagonXIcon aria-hidden="true" />
        <AlertDescription className="flex items-center gap-3 text-error">
          {getErrorMessage(loadError)}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              // Only refetch queries that are actually enabled.
              void roomQuery.refetch();
              if (canManage) void draftQuery.refetch();
              void seatTypesQuery.refetch();
              if (needPublished) void publishedQuery.refetch();
            }}
          >
            {t('Retry')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const loading =
    roomQuery.isLoading ||
    (canManage && draftQuery.isLoading) ||
    seatTypesQuery.isLoading ||
    (needPublished && publishedQuery.isLoading) ||
    !ready;

  if (loading) return <PageLoading />;

  const statusLabel =
    baseline.kind === 'draft'
      ? t('Draft v{{version}}', { version: baseline.version })
      : baseline.kind === 'published'
        ? canManage
          ? t('Published v{{version}}. Save to create a new draft', { version: baseline.version })
          : t('Published v{{version}}', { version: baseline.version })
        : canManage
          ? t('New layout')
          : t('No published layout');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">
            {t('Seat layout · {{name}}', { name: room.name })}
          </h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
            <span
              className={cn(
                'inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium',
                baseline.kind === 'draft' && 'border-seat-vip-border text-foreground',
              )}
            >
              {statusLabel}
            </span>
            {dirty && <span className="text-warning">{t('Unsaved changes')}</span>}
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <Button onClick={save} disabled={!dirty || !editable} aria-busy={pending || undefined}>
              {saveMutation.isPending && (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              )}
              {saveMutation.isPending ? t('Saving…') : t('Save draft')}
            </Button>
            <Button
              variant="outline"
              onClick={() => setPublishConfirm(true)}
              disabled={baseline.kind !== 'draft' || dirty || pending || closed || roomClosed}
              title={dirty ? t('Save before publishing') : undefined}
            >
              {publishMutation.isPending ? t('Publishing…') : t('Publish')}
            </Button>
          </div>
        )}
      </div>

      {alertMessage && (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{alertMessage}</AlertDescription>
        </Alert>
      )}
      {invalidMessage && (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{invalidMessage}</AlertDescription>
        </Alert>
      )}
      {changedConflict && (
        <Alert variant="warning">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex items-center gap-3">
            {t('This draft was changed elsewhere. Reload to keep editing.')}
            <Button
              variant="outline"
              size="sm"
              onClick={() => void reloadFromServer()}
              disabled={reloading}
              aria-busy={reloading || undefined}
            >
              {reloading && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
              {reloading ? t('Reloading…') : t('Reload draft')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {(closed || roomClosed) && !alertMessage && (
        <Alert variant="info">
          <AlertDescription>
            {t('This room or cinema is closed. The layout is read-only.')}
          </AlertDescription>
        </Alert>
      )}

      {canManage && (
        <div className="space-y-3 rounded-xl border border-border bg-panel p-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Brush')}>
            <span className="text-xs font-medium text-muted-foreground">{t('Brush')}</span>
            {seatTypes.map((type) => (
              <Button
                key={type.code}
                type="button"
                variant={
                  brush.kind === 'seat' && brush.seatTypeCode === type.code ? 'default' : 'outline'
                }
                size="sm"
                aria-pressed={brush.kind === 'seat' && brush.seatTypeCode === type.code}
                disabled={!editable}
                onClick={() =>
                  setBrush({ kind: 'seat', seatTypeCode: type.code, width: type.width })
                }
              >
                <span
                  className={cn(
                    'inline-block size-3 rounded-[3px] border',
                    seatTypeClasses(type.code),
                  )}
                  aria-hidden="true"
                />
                {type.name}
                {type.width > 1 ? ` ×${type.width}` : ''}
              </Button>
            ))}
            <Button
              type="button"
              variant={brush.kind === 'aisle' ? 'default' : 'outline'}
              size="sm"
              aria-pressed={brush.kind === 'aisle'}
              disabled={!editable}
              onClick={() => setBrush({ kind: 'aisle' })}
            >
              {t('Aisle')}
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="grid-rows" className="text-xs">
                {t('Rows')}
              </Label>
              <Input
                id="grid-rows"
                type="number"
                min={1}
                max={30}
                className="w-20"
                value={resizeInput.rows}
                aria-invalid={!!resizeError}
                aria-describedby={resizeError ? 'grid-size-error' : undefined}
                onChange={(e) => setResizeInput((v) => ({ ...v, rows: e.target.value }))}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="grid-cols" className="text-xs">
                {t('Columns')}
              </Label>
              <Input
                id="grid-cols"
                type="number"
                min={1}
                max={50}
                className="w-20"
                value={resizeInput.cols}
                aria-invalid={!!resizeError}
                aria-describedby={resizeError ? 'grid-size-error' : undefined}
                onChange={(e) => setResizeInput((v) => ({ ...v, cols: e.target.value }))}
              />
            </div>
            <Button variant="outline" size="sm" disabled={!editable} onClick={submitResize}>
              {t('Apply size')}
            </Button>
          </div>
          {resizeError && (
            <p id="grid-size-error" className="text-xs text-error">
              {resizeError}
            </p>
          )}
        </div>
      )}

      <LayoutEditorGrid
        grid={grid}
        seats={seats}
        seatMeta={baseline.seatMeta}
        disabled={!editable}
        invalidAnchor={invalidSeat}
        onPaint={handlePaint}
      />

      <div
        className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground"
        role="group"
        aria-label={t('Legend')}
      >
        {seatTypes.map((type) => (
          <span key={type.code} className="flex items-center gap-1.5">
            <span
              className={cn('inline-block size-3 rounded-[3px] border', seatTypeClasses(type.code))}
              aria-hidden="true"
            />
            {type.name}
            {type.width > 1
              ? ` ${t('({{width}} cells, {{maxOccupancy}} guests)', { width: type.width, maxOccupancy: type.maxOccupancy })}`
              : ''}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-[3px] bg-surface/60" aria-hidden="true" />
          {t('Aisle')}
        </span>
      </div>

      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <ConfirmDialog
        open={resizeConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setResizeConfirm(null);
        }}
        variant="destructive"
        title={t('Resize grid?')}
        description={t('{{removed}} seat(s) will be removed.', {
          removed: resizeConfirm?.removed ?? 0,
        })}
        confirmLabel={t('Resize')}
        onConfirm={async () => {
          if (!resizeConfirm || !editable) return;
          const { remaining } = previewResize(seats, resizeConfirm.next);
          setGrid(resizeConfirm.next);
          setSeats(remaining);
          setResizeConfirm(null);
        }}
      />

      <ConfirmDialog
        open={publishConfirm}
        onOpenChange={setPublishConfirm}
        title={t('Publish this layout?')}
        description={t(
          'Existing showtimes keep the layout they were created with. The new layout applies to future showtimes.',
        )}
        confirmLabel={t('Publish')}
        onConfirm={async () => {
          setPublishConfirm(false);
          publish();
        }}
      />

      <ConfirmDialog
        open={leaveConfirm}
        onOpenChange={(open) => {
          if (!open) {
            setLeaveConfirm(false);
            blocker.reset?.();
          }
        }}
        variant="destructive"
        title={t('Discard unsaved changes?')}
        description={t('You have unsaved layout changes. Leaving now discards them.')}
        confirmLabel={t('Discard changes')}
        onConfirm={async () => {
          setLeaveConfirm(false);
          blocker.proceed?.();
        }}
      />
    </div>
  );
}
