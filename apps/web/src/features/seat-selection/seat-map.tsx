import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { seatTypeLabel } from '@/features/booking/seat-type-label';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';
import {
  isSelectable,
  seatState,
  seatStateClasses,
  type PriceMap,
  type SeatMapSeat,
  type SeatVisualState,
} from './seat-map.rules';

function seatStateLabel(
  seat: SeatMapSeat,
  state: SeatVisualState,
  isPriced: boolean,
  isOwn: boolean,
): string {
  if (state === 'selected') return tKey('selected', 'booking');
  if (state === 'own') return tKey('your seat', 'booking');
  if (state === 'held') return tKey('held', 'booking');
  if (state === 'sold') return tKey('sold', 'booking');
  if (!isPriced) return tKey('not available for sale', 'booking');
  if (seat.availability === 'unavailable') return tKey('unavailable', 'booking');
  if (isOwn) return tKey('available, currently in your order', 'booking');
  return tKey('available', 'booking');
}

function neighbors(rows: SeatMapSeat[][], seat: SeatMapSeat, dir: 'up' | 'down') {
  const rowIdx = rows.findIndex((row) => row.some((s) => s.id === seat.id));
  const target = rows[dir === 'up' ? rowIdx - 1 : rowIdx + 1];
  if (!target) return null;
  const center = seat.x + seat.width / 2;
  let best: SeatMapSeat | null = null;
  let bestDist = Infinity;
  for (const s of target) {
    const overlap = s.x < seat.x + seat.width && seat.x < s.x + s.width;
    const dist = overlap ? 0 : Math.abs(s.x + s.width / 2 - center);
    if (dist < bestDist) {
      best = s;
      bestDist = dist;
    }
  }
  return best;
}

export function SeatMap({
  gridRows,
  gridCols,
  seats,
  prices,
  selectedIds,
  ownSeatIds,
  readOnly,
  onToggle,
}: {
  gridRows: number;
  gridCols: number;
  seats: SeatMapSeat[];
  prices: PriceMap;
  selectedIds: ReadonlySet<string>;
  ownSeatIds: ReadonlySet<string>;
  readOnly: boolean;
  onToggle: (seatId: string) => void;
}) {
  const { t } = useTranslation('booking');
  const [focusId, setFocusId] = useState<string | null>(null);
  const refs = useRef(new Map<string, HTMLButtonElement | null>());

  // One anchor cell per seat; trim empty outer columns so any layout stays centered.
  const { rows, anchors, visibleCols, minX } = useMemo(() => {
    const covered = new Map<string, SeatMapSeat>();
    let minX = seats.length > 0 ? Infinity : 0;
    let maxX = seats.length > 0 ? -Infinity : gridCols - 1;
    for (const seat of seats) {
      if (seat.x < minX) minX = seat.x;
      if (seat.x + seat.width - 1 > maxX) maxX = seat.x + seat.width - 1;
      for (let dx = 0; dx < seat.width; dx++) {
        covered.set(`${seat.y}:${seat.x + dx}`, seat);
      }
    }
    const visibleCols = Math.max(1, maxX - minX + 1);
    const rows: (SeatMapSeat | null)[][] = [];
    for (let y = 0; y < gridRows; y++) {
      rows.push(
        Array.from(
          { length: visibleCols },
          (_, offset) => covered.get(`${y}:${minX + offset}`) ?? null,
        ),
      );
    }
    const byRow = new Map<number, SeatMapSeat[]>();
    for (const seat of seats) {
      const row = byRow.get(seat.y);
      if (row) row.push(seat);
      else byRow.set(seat.y, [seat]);
    }
    const anchors = [...byRow.keys()]
      .sort((a, b) => a - b)
      .map((y) => byRow.get(y)!.sort((a, b) => a.x - b.x));
    return { rows, anchors, visibleCols, minX };
  }, [seats, gridRows, gridCols]);

  // Exactly one tab stop: the focused seat, falling back to the first seat in
  // reading order when nothing (or a removed seat) is focused.
  const firstSeatId = anchors[0]?.[0]?.id ?? null;
  const focusableId = focusId && seats.some((s) => s.id === focusId) ? focusId : firstSeatId;

  const onKeyDown = (seat: SeatMapSeat) => (event: KeyboardEvent<HTMLButtonElement>) => {
    const move = (target: SeatMapSeat | null | undefined) => {
      const element = target ? refs.current.get(target.id) : null;
      if (element) {
        event.preventDefault();
        element.focus();
      }
    };
    const row = anchors.find((r) => r.some((s) => s.id === seat.id));
    const idx = row?.findIndex((s) => s.id === seat.id) ?? -1;
    switch (event.key) {
      case 'ArrowRight':
        move(row?.[idx + 1]);
        break;
      case 'ArrowLeft':
        move(row?.[idx - 1]);
        break;
      case 'ArrowUp':
        move(neighbors(anchors, seat, 'up'));
        break;
      case 'ArrowDown':
        move(neighbors(anchors, seat, 'down'));
        break;
      case 'Home':
        move(row?.[0]);
        break;
      case 'End':
        move(row?.[row.length - 1]);
        break;
    }
  };

  return (
    <div className="overflow-x-auto pb-2">
      <div className="mx-auto mb-4 flex w-fit flex-col items-center">
        <div
          aria-hidden
          className="mb-6 w-full rounded-b-2xl border-x border-b border-primary/35 bg-primary/10 px-6 py-1.5 text-center text-xs font-semibold uppercase tracking-[0.3em] text-primary/90"
        >
          {t('Screen')}
        </div>
        <div
          role="grid"
          aria-label={t('Seat map')}
          aria-rowcount={gridRows}
          className="mx-auto grid w-fit gap-1.5"
          style={{
            gridTemplateColumns: `auto repeat(${visibleCols}, minmax(2.25rem, 2.5rem)) auto`,
          }}
        >
          {rows.map((row, y) => {
            const rowLabel = row.find((s) => s)?.rowLabel ?? '';
            return (
              <div key={`row-${y}`} role="row" className="contents">
                <div
                  aria-hidden
                  className="flex w-6 items-center justify-center text-xs text-subtle-foreground"
                >
                  {rowLabel}
                </div>
                {row.map((seat, offset) => {
                  const x = minX + offset;
                  const key = `c-${y}-${x}`;
                  if (!seat) {
                    return <div key={key} role="gridcell" aria-hidden className="h-9" />;
                  }
                  if (seat.x !== x) return null; // tail cell of a wide seat
                  const state = seatState(seat, selectedIds, ownSeatIds, prices);
                  const selectable = isSelectable(seat, prices, ownSeatIds, readOnly);
                  const price = prices.get(seat.seatTypeCode);
                  const label = [
                    t('Seat {{seat}}', { seat: seat.seatCode }),
                    seatTypeLabel(seat.seatTypeCode),
                    price === undefined ? null : formatCurrency(price),
                    t(seatStateLabel(seat, state, price !== undefined, ownSeatIds.has(seat.id))),
                  ]
                    .filter(Boolean)
                    .join(', ');
                  return (
                    <div
                      key={key}
                      role="gridcell"
                      style={{ gridColumn: `span ${seat.width} / span ${seat.width}` }}
                    >
                      <button
                        ref={(el) => {
                          refs.current.set(seat.id, el);
                        }}
                        type="button"
                        tabIndex={focusableId === seat.id ? 0 : -1}
                        aria-pressed={selectedIds.has(seat.id)}
                        aria-disabled={!selectable}
                        aria-label={label}
                        onFocus={() => setFocusId(seat.id)}
                        onKeyDown={onKeyDown(seat)}
                        onClick={() => selectable && onToggle(seat.id)}
                        className={cn(
                          'flex h-9 w-full min-w-8 items-center justify-center rounded-md border text-[10px] font-medium transition-colors',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          selectable ? 'cursor-pointer hover:brightness-125' : 'cursor-not-allowed',
                          seatStateClasses(state, seat.seatTypeCode),
                        )}
                      >
                        {seat.seatCode}
                      </button>
                    </div>
                  );
                })}
                <div
                  aria-hidden
                  className="flex w-6 items-center justify-center text-xs text-subtle-foreground"
                >
                  {rowLabel}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
