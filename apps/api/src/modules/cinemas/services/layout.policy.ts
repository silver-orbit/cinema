import { MAX_GRID_COLS, MAX_GRID_ROWS, MAX_LAYOUT_SEATS } from '@repo/contracts';
import { LayoutException } from '../cinemas.errors';
import type { DraftInput, LabelledSeat } from '../model/layout.model';

function rowName(n: number) {
  let name = '';
  while (n > 0) {
    n--;
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26);
  }
  return name;
}

export function labelSeats(
  { gridRows, gridCols, seats }: DraftInput,
  widths: ReadonlyMap<string, number>,
): LabelledSeat[] {
  if (
    !Number.isInteger(gridRows) ||
    gridRows < 1 ||
    gridRows > MAX_GRID_ROWS ||
    !Number.isInteger(gridCols) ||
    gridCols < 1 ||
    gridCols > MAX_GRID_COLS ||
    seats.length > MAX_LAYOUT_SEATS
  ) {
    throw new LayoutException('LAYOUT.INVALID_GRID', 'Invalid layout dimensions or seat count');
  }
  const occupied = new Set<number>();
  for (const [index, { x, y, seatTypeCode }] of seats.entries()) {
    const width = widths.get(seatTypeCode);
    if (!width)
      throw new LayoutException(
        'LAYOUT.INVALID_SEAT',
        'Unknown seat type',
        `seats.${index}.seatTypeCode`,
      );
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      y >= gridRows ||
      x + width > gridCols
    ) {
      throw new LayoutException(
        'LAYOUT.INVALID_SEAT',
        'Seat exceeds grid bounds',
        `seats.${index}`,
      );
    }
    for (let offset = 0; offset < width; offset++) {
      const cell = y * gridCols + x + offset;
      if (occupied.has(cell))
        throw new LayoutException(
          'LAYOUT.INVALID_SEAT',
          'Seat overlaps another seat',
          `seats.${index}`,
        );
      occupied.add(cell);
    }
  }
  let lastRow = -1;
  let row = 0;
  let column = 0;
  return [...seats]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((seat) => {
      if (lastRow !== seat.y) {
        lastRow = seat.y;
        row++;
        column = 0;
      }
      return { ...seat, rowLabel: rowName(row), columnNumber: ++column };
    });
}
