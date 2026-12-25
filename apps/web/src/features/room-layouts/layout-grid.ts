// Pure seat-grid model for the layout editor; mirrors the reference in issue #154.
export type Cell = { x: number; y: number };
export type Seat = Cell & { seatTypeCode: string; width: number };
export type Grid = { rows: number; cols: number };
export type Brush = { kind: 'aisle' } | { kind: 'seat'; seatTypeCode: string; width: number };

const SEAT_TYPE_CLASSES: Record<string, string> = {
  STANDARD: 'bg-seat-standard border-border',
  VIP: 'bg-seat-vip border-seat-vip-border',
  COUPLE: 'bg-seat-couple border-seat-couple-border',
};

export function seatTypeClasses(code: string): string {
  return SEAT_TYPE_CLASSES[code] ?? 'bg-surface-2 border-seat-held-border';
}

/** A seat occupies a horizontal half-open interval on its anchor row. */
export function intersects(seat: Seat, cell: Cell, width: number): boolean {
  return seat.y === cell.y && seat.x < cell.x + width && cell.x < seat.x + seat.width;
}

export function fits(grid: Grid, cell: Cell, width: number): boolean {
  return cell.x >= 0 && cell.y >= 0 && cell.y < grid.rows && cell.x + width <= grid.cols;
}

/** New seat replaces every intersecting seat; aisle removes intersected seats. */
export function applyBrush(seats: Seat[], grid: Grid, cell: Cell, brush: Brush): Seat[] {
  const width = brush.kind === 'seat' ? brush.width : 1;
  if (!fits(grid, cell, width)) return seats;

  const remaining = seats.filter((seat) => !intersects(seat, cell, width));
  if (brush.kind === 'aisle') return remaining;

  return [...remaining, { ...cell, seatTypeCode: brush.seatTypeCode, width }];
}

export function previewResize(seats: Seat[], nextGrid: Grid) {
  const remaining = seats.filter((seat) => fits(nextGrid, seat, seat.width));
  return { remaining, removedCount: seats.length - remaining.length };
}

/** DTO fields only, sorted by y then x, so paint order never matters. */
export function serialize(seats: Seat[]) {
  return [...seats]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map(({ x, y, seatTypeCode }) => ({ x, y, seatTypeCode }));
}

/** Dirty check: grid size plus serialized seats. */
export function snapshot(grid: Grid, seats: Seat[]): string {
  return JSON.stringify({ rows: grid.rows, cols: grid.cols, seats: serialize(seats) });
}
