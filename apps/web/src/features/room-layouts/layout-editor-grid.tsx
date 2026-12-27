import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import {
  seatTypeClasses,
  type Cell,
  type Grid,
  type Seat,
} from '@/features/room-layouts/layout-grid';

export type SeatMeta = {
  seatCode: string;
  rowLabel: string;
  columnNumber: number;
  seatTypeCode: string;
  width: number;
};

type LayoutEditorGridProps = {
  grid: Grid;
  seats: Seat[];
  /** Server labels keyed "y:x" of the seat's anchor cell. */
  seatMeta: ReadonlyMap<string, SeatMeta>;
  disabled?: boolean;
  invalidAnchor?: Cell | null;
  onPaint: (cell: Cell) => void;
};

const key = (c: Cell) => `${c.y}:${c.x}`;

export function LayoutEditorGrid({
  grid,
  seats,
  seatMeta,
  disabled = false,
  invalidAnchor,
  onPaint,
}: LayoutEditorGridProps) {
  const { t } = useTranslation('admin');
  const [focusCell, setFocusCell] = useState<Cell>({ x: 0, y: 0 });
  // Keep a valid tab stop after the grid shrinks.
  if (focusCell.x >= grid.cols || focusCell.y >= grid.rows) {
    setFocusCell({
      x: Math.min(focusCell.x, grid.cols - 1),
      y: Math.min(focusCell.y, grid.rows - 1),
    });
  }
  const cellRefs = useRef(new Map<string, HTMLButtonElement>());
  const dragging = useRef(false);
  const lastCell = useRef<string | null>(null);

  // Seat covering each cell (wide seats cover their tail cells too).
  const cover = useMemo(() => {
    const map = new Map<string, Seat>();
    for (const seat of seats) {
      for (let dx = 0; dx < seat.width; dx++) {
        map.set(`${seat.y}:${seat.x + dx}`, seat);
      }
    }
    return map;
  }, [seats]);

  useEffect(() => {
    const stop = () => {
      dragging.current = false;
      lastCell.current = null;
    };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);

  const paint = (cell: Cell) => {
    lastCell.current = key(cell);
    onPaint(cell);
  };

  const moveFocus = (next: Cell) => {
    const clamped = {
      x: Math.min(Math.max(next.x, 0), grid.cols - 1),
      y: Math.min(Math.max(next.y, 0), grid.rows - 1),
    };
    setFocusCell(clamped);
    cellRefs.current.get(key(clamped))?.focus();
  };

  const onCellKeyDown = (cell: Cell, event: React.KeyboardEvent) => {
    const moves: Record<string, Cell> = {
      ArrowUp: { x: cell.x, y: cell.y - 1 },
      ArrowDown: { x: cell.x, y: cell.y + 1 },
      ArrowLeft: { x: cell.x - 1, y: cell.y },
      ArrowRight: { x: cell.x + 1, y: cell.y },
      Home: { x: 0, y: cell.y },
      End: { x: grid.cols - 1, y: cell.y },
    };
    if (event.key in moves) {
      event.preventDefault();
      moveFocus(moves[event.key]);
      return;
    }
    if (!disabled && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      paint(cell);
    }
  };

  const metaFor = (seat: Seat): SeatMeta | undefined => {
    const meta = seatMeta.get(key(seat));
    // Server labels only apply while the seat still matches the saved layout.
    return meta && meta.seatTypeCode === seat.seatTypeCode && meta.width === seat.width
      ? meta
      : undefined;
  };

  const isInvalidSeat = (seat: Seat) =>
    !!invalidAnchor && invalidAnchor.x === seat.x && invalidAnchor.y === seat.y;

  const describeCell = (cell: Cell): string => {
    const seat = cover.get(key(cell));
    if (!seat) return t('Row {{y}}, column {{x}}, aisle', { y: cell.y + 1, x: cell.x + 1 });
    const meta = metaFor(seat);
    const label = meta
      ? t('{{seatTypeCode}} seat {{seatCode}}', {
          seatTypeCode: seat.seatTypeCode,
          seatCode: meta.seatCode,
        })
      : t('{{seatTypeCode}} seat', { seatTypeCode: seat.seatTypeCode });
    const position = { y: cell.y + 1, x: cell.x + 1, label };
    return isInvalidSeat(seat)
      ? t('Row {{y}}, column {{x}}, {{label}}, invalid', position)
      : t('Row {{y}}, column {{x}}, {{label}}', position);
  };

  const cells: Cell[] = [];
  for (let y = 0; y < grid.rows; y++) {
    for (let x = 0; x < grid.cols; x++) cells.push({ x, y });
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-deep p-3">
      <div
        role="grid"
        aria-label={t('Seat layout grid')}
        aria-readonly={disabled || undefined}
        className="grid w-max gap-[3px]"
        style={{
          gridTemplateColumns: `repeat(${grid.cols}, minmax(1.4rem, 1.6rem))`,
          gridTemplateRows: `repeat(${grid.rows}, 1.75rem)`,
        }}
        onPointerLeave={() => {
          dragging.current = false;
          lastCell.current = null;
        }}
      >
        {cells.map((cell) => (
          <button
            key={`cell-${key(cell)}`}
            ref={(el) => {
              if (el) cellRefs.current.set(key(cell), el);
              else cellRefs.current.delete(key(cell));
            }}
            type="button"
            role="gridcell"
            tabIndex={focusCell.x === cell.x && focusCell.y === cell.y ? 0 : -1}
            aria-label={describeCell(cell)}
            aria-disabled={disabled || undefined}
            className={cn(
              'rounded-[3px] border border-transparent bg-surface/60 outline-none transition-colors',
              !disabled &&
                'hover:bg-surface-2 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/60',
              disabled && 'cursor-default opacity-70',
            )}
            style={{ gridColumn: cell.x + 1, gridRow: cell.y + 1 }}
            onFocus={() => setFocusCell(cell)}
            onKeyDown={(e) => onCellKeyDown(cell, e)}
            onPointerDown={(e) => {
              if (disabled) return;
              e.preventDefault();
              dragging.current = true;
              paint(cell);
            }}
            onPointerEnter={() => {
              if (!disabled && dragging.current && lastCell.current !== key(cell)) paint(cell);
            }}
          />
        ))}
        {seats.map((seat) => {
          const meta = metaFor(seat);
          const invalid = isInvalidSeat(seat);
          return (
            <div
              key={`seat-${key(seat)}`}
              aria-hidden="true"
              className={cn(
                'pointer-events-none z-10 flex items-center justify-center overflow-hidden rounded-[4px] border text-[10px] font-semibold text-foreground/90',
                seatTypeClasses(seat.seatTypeCode),
                invalid && 'border-error ring-2 ring-error',
              )}
              style={{
                gridColumn: `${seat.x + 1} / span ${seat.width}`,
                gridRow: seat.y + 1,
              }}
            >
              {meta?.seatCode ?? ''}
            </div>
          );
        })}
      </div>
    </div>
  );
}
