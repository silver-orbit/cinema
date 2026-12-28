import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/api/errors';
import {
  useGetRoomLayout,
  useListRoomLayouts,
} from '@/api/generated/endpoints/room-layouts/room-layouts';
import { RoomLayoutSummaryStatus, type Room, type RoomLayoutSummary } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { LayoutPreviewGrid } from '@/features/rooms/layout-preview-grid';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

const STATUS_LABEL: Record<RoomLayoutSummary['status'], string> = {
  [RoomLayoutSummaryStatus.draft]: tKey('Draft', 'admin'),
  [RoomLayoutSummaryStatus.published]: tKey('Published', 'admin'),
  [RoomLayoutSummaryStatus.retired]: tKey('Retired', 'admin'),
};

/**
 * Read-only preview of a room's layout versions. Selecting a version loads its seats.
 * Defaults to the published version, else the newest.
 */
export function RoomLayoutPreviewSheet({
  room,
  open,
  onOpenChange,
}: {
  room: Room;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>
            {t('Layout versions · {{name}} ({{code}})', { name: room.name, code: room.code })}
          </SheetTitle>
          <SheetDescription>
            {room.publishedLayout
              ? t('Currently on version {{version}}.', { version: room.publishedLayout.version })
              : t('No published layout yet.')}
          </SheetDescription>
        </SheetHeader>
        {open ? <SheetBody room={room} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function SheetBody({ room }: { room: Room }) {
  const { t } = useTranslation('admin');
  const versionsQuery = useListRoomLayouts(room.id, { page: 1, limit: 100 });
  const versions = versionsQuery.data?.data ?? [];

  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const selected =
    versions.find((v) => v.id === selectedId) ??
    versions.find(
      (v) =>
        v.id === room.publishedLayout?.layoutId || v.status === RoomLayoutSummaryStatus.published,
    ) ??
    versions[0];

  const layoutQuery = useGetRoomLayout(selected?.id ?? '', {
    query: { enabled: selected !== undefined },
  });
  const layout = layoutQuery.data?.data;

  if (versionsQuery.isPending) {
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={t('Loading layout versions')}
        className="space-y-3 px-4 pb-4"
      >
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (versionsQuery.isError) {
    return (
      <Alert variant="error" className="mx-4">
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
          <span>{getErrorMessage(versionsQuery.error)}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={versionsQuery.isFetching}
            onClick={() => void versionsQuery.refetch()}
          >
            {t('Try again')}
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (versions.length === 0) {
    return <p className="px-4 text-sm text-muted-foreground">{t('No layout versions yet.')}</p>;
  }

  return (
    <div className="flex flex-col gap-4 px-4 pb-6">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('Layout versions')}>
        {versions.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={selected?.id === v.id}
            onClick={() => setSelectedId(v.id)}
            className={cn(
              'rounded-lg border px-3 py-2 text-left text-xs transition-colors',
              selected?.id === v.id
                ? 'border-primary bg-primary/15 text-foreground'
                : 'border-white/10 bg-surface-2 text-muted-foreground hover:text-foreground',
            )}
          >
            <span className="block font-semibold">v{v.version}</span>
            <span className="block">
              {t(STATUS_LABEL[v.status])}
              {v.publishedAt ? ` · ${formatDate(v.publishedAt)}` : ''}
            </span>
            <span className="block text-[11px]">
              {t('{{seatCount}} seats · capacity {{capacity}}', {
                seatCount: v.seatCount,
                capacity: v.capacity,
              })}
            </span>
          </button>
        ))}
      </div>

      {layoutQuery.isPending ? (
        <div role="status" aria-busy="true" aria-label={t('Loading layout')} className="space-y-2">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-48 w-full" />
        </div>
      ) : layoutQuery.isError ? (
        <Alert variant="error">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(layoutQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={layoutQuery.isFetching}
              onClick={() => void layoutQuery.refetch()}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : !layout || !layout.seats ? (
        <p className="text-sm text-muted-foreground">{t('This version has no seat data.')}</p>
      ) : (
        <LayoutPreviewGrid
          gridRows={layout.gridRows}
          gridCols={layout.gridCols}
          seats={layout.seats}
        />
      )}
    </div>
  );
}
