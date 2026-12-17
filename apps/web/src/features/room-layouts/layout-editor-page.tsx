import { can } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useBlocker, useParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetLayoutDraftQueryKey,
  getGetRoomQueryKey,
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

export function LayoutEditorPage() {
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
  const lastSent = useRef<{ x: number; y: number; seatTypeCode: string }[]>([]);

  // Resolve the baseline once the needed data is in (draft → published → new grid),
  // and re-adopt when the server source changes while the editor is clean.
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
      : draftResolved && !publishedLayoutId
        ? {
            key: 'new',
            make: () => ({
              kind: 'new',
              expectedDraftId: null,
              expectedUpdatedAt: null,
              version: 0,
              grid: NEW_GRID,
              seats: [],
              seatMeta: new Map(),
            }),
          }
        : null;

  const dirty =
    baseline !== null && snapshot(grid, seats) !== snapshot(baseline.grid, baseline.seats);

  if (source && source.key !== adoptedKey && !dirty) {
    const next = source.make();
    setBaseline(next);
    setAdoptedKey(source.key);
    setGrid(next.grid);
    setSeats(next.seats);
    setResizeInput({ rows: String(next.grid.rows), cols: String(next.grid.cols) });
  }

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
        toast.success('Layout saved');
      },
    },
  });
  const publishMutation = usePublishLayoutDraft({
    mutation: {
      onSuccess: () => {
        toast.success('Layout published');
        // Draft refetches as null → the render-phase adoption re-initialises
        // from the newly published layout once it loads.
        invalidateLists();
      },
    },
  });
  const pending = saveMutation.isPending || publishMutation.isPending;
  const roomClosed = roomQuery.data?.data.status === 'closed';
  const editable = canManage && !closed && !roomClosed && !pending;

  const adoptBaseline = (kind: 'draft' | 'published', layout: RoomLayout) => {
    const next = baselineFromLayout(kind, layout);
    setAdoptedKey(`${kind === 'draft' ? 'draft' : 'pub'}:${layout.id}:${layout.updatedAt}`);
    setBaseline(next);
    setGrid(next.grid);
    setSeats(next.seats);
    setInvalidSeat(null);
    setInvalidMessage(null);
    setAlertMessage(null);
    setChangedConflict(false);
  };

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
            `Seat at row ${sent.y + 1}, column ${sent.x + 1}: ${detail?.message ?? getErrorMessage(error)}`,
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
    if (!baseline) return;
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
      { onError: handleError },
    );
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
    const rows = Math.floor(Number(resizeInput.rows));
    const cols = Math.floor(Number(resizeInput.cols));
    if (!Number.isInteger(rows) || rows < 1 || rows > 30) {
      setResizeError('Rows must be a whole number between 1 and 30.');
      return;
    }
    if (!Number.isInteger(cols) || cols < 1 || cols > 50) {
      setResizeError('Columns must be a whole number between 1 and 50.');
      return;
    }
    applyResize({ rows, cols });
  };

  const handlePaint = (cell: Cell) => {
    setSeats((current) => applyBrush(current, grid, cell, brush));
    setInvalidSeat(null);
    setInvalidMessage(null);
    const what = brush.kind === 'seat' ? `${brush.seatTypeCode} seat` : 'aisle';
    setAnnouncement(`${what} applied at row ${cell.y + 1}, column ${cell.x + 1}`);
  };

  const reloadDraft = () => {
    // Reset to the current baseline (clears dirty) so render-phase adoption can
    // pick up whatever the refetch returns — same draft, published, or empty.
    if (baseline) {
      setGrid(baseline.grid);
      setSeats(baseline.seats);
    }
    setAdoptedKey(null);
    setChangedConflict(false);
    setAlertMessage(null);
    setInvalidSeat(null);
    setInvalidMessage(null);
    void draftQuery.refetch();
  };

  if (roomQuery.isError && roomQuery.error instanceof ApiError && roomQuery.error.status === 404) {
    return (
      <Alert variant="error">
        <OctagonXIcon aria-hidden="true" />
        <AlertDescription className="text-error">
          This room does not exist or was deleted.
        </AlertDescription>
      </Alert>
    );
  }

  const loadError =
    roomQuery.error ??
    (canManage ? draftQuery.error : null) ??
    seatTypesQuery.error ??
    publishedQuery.error;
  if (loadError) {
    return (
      <Alert variant="error">
        <OctagonXIcon aria-hidden="true" />
        <AlertDescription className="flex items-center gap-3 text-error">
          {getErrorMessage(loadError)}
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              void roomQuery.refetch();
              void draftQuery.refetch();
              void seatTypesQuery.refetch();
              void publishedQuery.refetch();
            }}
          >
            Retry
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
    baseline === null;

  if (loading) return <PageLoading />;

  const room = roomQuery.data!.data;
  const statusLabel =
    baseline.kind === 'draft'
      ? `Draft v${baseline.version}`
      : baseline.kind === 'published'
        ? canManage
          ? `Published v${baseline.version} — save to create a new draft`
          : `Published v${baseline.version}`
        : canManage
          ? 'New layout'
          : 'No published layout';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Seat layout — {room.name}</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
            <span
              className={cn(
                'inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium',
                baseline.kind === 'draft' && 'border-seat-vip-border text-foreground',
              )}
            >
              {statusLabel}
            </span>
            {dirty && <span className="text-warning">Unsaved changes</span>}
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <Button onClick={save} disabled={!dirty || pending} aria-busy={pending || undefined}>
              {saveMutation.isPending && (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              )}
              {saveMutation.isPending ? 'Saving…' : 'Save draft'}
            </Button>
            <Button
              variant="outline"
              onClick={() => setPublishConfirm(true)}
              disabled={baseline.kind !== 'draft' || dirty || pending || closed || roomClosed}
              title={dirty ? 'Save before publishing' : undefined}
            >
              {publishMutation.isPending ? 'Publishing…' : 'Publish'}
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
            This draft was changed elsewhere. Reload to keep editing.
            <Button variant="outline" size="sm" onClick={reloadDraft}>
              Reload draft
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {(closed || roomClosed) && !alertMessage && (
        <Alert variant="info">
          <AlertDescription>
            This room or cinema is closed. The layout is read-only.
          </AlertDescription>
        </Alert>
      )}

      {canManage && (
        <div className="space-y-3 rounded-xl border border-border bg-panel p-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Brush">
            <span className="text-xs font-medium text-muted-foreground">Brush</span>
            {seatTypes.map((t) => (
              <Button
                key={t.code}
                type="button"
                variant={
                  brush.kind === 'seat' && brush.seatTypeCode === t.code ? 'default' : 'outline'
                }
                size="sm"
                aria-pressed={brush.kind === 'seat' && brush.seatTypeCode === t.code}
                onClick={() => setBrush({ kind: 'seat', seatTypeCode: t.code, width: t.width })}
              >
                <span
                  className={cn(
                    'inline-block size-3 rounded-[3px] border',
                    seatTypeClasses(t.code),
                  )}
                  aria-hidden="true"
                />
                {t.name}
                {t.width > 1 ? ` ×${t.width}` : ''}
              </Button>
            ))}
            <Button
              type="button"
              variant={brush.kind === 'aisle' ? 'default' : 'outline'}
              size="sm"
              aria-pressed={brush.kind === 'aisle'}
              onClick={() => setBrush({ kind: 'aisle' })}
            >
              Aisle
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="grid-rows" className="text-xs">
                Rows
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
                Columns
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
            <Button variant="outline" size="sm" disabled={pending} onClick={submitResize}>
              Apply size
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
        aria-label="Legend"
      >
        {seatTypes.map((t) => (
          <span key={t.code} className="flex items-center gap-1.5">
            <span
              className={cn('inline-block size-3 rounded-[3px] border', seatTypeClasses(t.code))}
              aria-hidden="true"
            />
            {t.name}
            {t.width > 1 ? ` (${t.width} cells, ${t.maxOccupancy} guests)` : ''}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-[3px] bg-surface/60" aria-hidden="true" />
          Aisle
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
        title="Resize grid?"
        description={`${resizeConfirm?.removed ?? 0} seat(s) will be removed.`}
        confirmLabel="Resize"
        onConfirm={async () => {
          if (!resizeConfirm) return;
          const { remaining } = previewResize(seats, resizeConfirm.next);
          setGrid(resizeConfirm.next);
          setSeats(remaining);
          setResizeConfirm(null);
        }}
      />

      <ConfirmDialog
        open={publishConfirm}
        onOpenChange={setPublishConfirm}
        title="Publish this layout?"
        description="Existing showtimes keep the layout they were created with. The new layout applies to future showtimes."
        confirmLabel="Publish"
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
        title="Discard unsaved changes?"
        description="You have unsaved layout changes. Leaving now discards them."
        confirmLabel="Discard changes"
        onConfirm={async () => {
          setLeaveConfirm(false);
          blocker.proceed?.();
        }}
      />
    </div>
  );
}
