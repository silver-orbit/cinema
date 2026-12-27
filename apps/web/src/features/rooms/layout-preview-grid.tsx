import { useTranslation } from 'react-i18next';
import type { RoomLayout } from '@/api/generated/model';
import { seatTypeClasses } from '@/features/room-layouts/layout-grid';
import { cn } from '@/lib/cn';

type LayoutSeat = NonNullable<RoomLayout['seats']>[number];

/**
 * Read-only seat map for a published/retired layout version: seats sit at (x, y)
 * spanning `width` cells; uncovered cells render as aisle/gap.
 */
export function LayoutPreviewGrid({
  gridRows,
  gridCols,
  seats,
}: {
  gridRows: number;
  gridCols: number;
  seats: LayoutSeat[];
}) {
  const { t } = useTranslation('admin');
  // Map each covered cell to the seat that owns it.
  const covered = new Map<string, LayoutSeat>();
  for (const seat of seats) {
    for (let dx = 0; dx < seat.width; dx++) {
      covered.set(`${seat.y}:${seat.x + dx}`, seat);
    }
  }

  const cells: (LayoutSeat | null)[][] = [];
  for (let y = 0; y < gridRows; y++) {
    cells.push(Array.from({ length: gridCols }, (_, x) => covered.get(`${y}:${x}`) ?? null));
  }

  return (
    <div className="overflow-x-auto">
      <div
        role="grid"
        aria-label={t('Seat layout')}
        className="grid w-fit gap-1"
        style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
      >
        {cells.map((row, y) =>
          row.map((seat, x) => {
            if (!seat) {
              return (
                <div
                  key={`${y}:${x}`}
                  role="gridcell"
                  aria-label={t('Aisle at row {{y}}, column {{x}}', { y: y + 1, x: x + 1 })}
                  className="size-6 rounded-sm"
                />
              );
            }
            if (seat.x !== x) return null; // tail cells of a wide seat
            const inactive = seat.status !== 'active';
            return (
              <div
                key={`${y}:${x}`}
                role="gridcell"
                aria-label={
                  inactive
                    ? t('Seat {{seatCode}}, {{seatTypeCode}}, inactive', {
                        seatCode: seat.seatCode,
                        seatTypeCode: seat.seatTypeCode,
                      })
                    : t('Seat {{seatCode}}, {{seatTypeCode}}', {
                        seatCode: seat.seatCode,
                        seatTypeCode: seat.seatTypeCode,
                      })
                }
                style={{ gridColumn: `span ${seat.width} / span ${seat.width}` }}
                className={cn(
                  'flex h-6 min-w-6 items-center justify-center rounded-sm border px-1 text-[9px] font-medium text-white',
                  seatTypeClasses(seat.seatTypeCode),
                  inactive && 'opacity-30 line-through',
                )}
              >
                {seat.seatCode}
              </div>
            );
          }),
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        {[...new Set(seats.map((s) => s.seatTypeCode))].map((code) => (
          <span key={code} className="flex items-center gap-1.5">
            <span className={cn('inline-block size-3 rounded-sm border', seatTypeClasses(code))} />
            {code}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-sm border border-dashed border-muted-foreground/40" />
          {t('Aisle')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block size-3 rounded-sm border border-border bg-surface-2 opacity-40" />
          {t('Inactive seat')}
        </span>
      </div>
    </div>
  );
}
