import { it, expect } from 'vitest';
import { labelSeats } from '@/modules/cinemas/services/layout.policy';

it('numbers occupied rows and physical seats in grid order, including AA', () => {
  const seats = Array.from({ length: 27 }, (_, y) => ({
    x: 4,
    y: y === 0 ? 0 : y + 1,
    seatTypeCode: 'TRIPLE',
  })).reverse();
  seats.push({ x: 0, y: 0, seatTypeCode: 'TRIPLE' });
  const result = labelSeats({ gridRows: 28, gridCols: 7, seats }, new Map([['TRIPLE', 3]]));
  expect(result[0]).toMatchObject({ x: 0, rowLabel: 'A', columnNumber: 1 });
  expect(result[1]).toMatchObject({ x: 4, rowLabel: 'A', columnNumber: 2 });
  expect(result.at(-1)).toMatchObject({ rowLabel: 'AA', columnNumber: 1 });
});

const widths = new Map([
  ['STANDARD', 1],
  ['TRIPLE', 3],
]);
const triple = { x: 1, y: 0, seatTypeCode: 'TRIPLE' };

it.each([1, 2, 3])('rejects an anchor on occupied column %i regardless of input order', (x) => {
  const single = { x, y: 0, seatTypeCode: 'STANDARD' };
  for (const seats of [
    [triple, single],
    [single, triple],
  ]) {
    expect(() => labelSeats({ gridRows: 1, gridCols: 4, seats }, widths)).toThrow('overlaps');
  }
});

it.each([
  { ...triple, x: -1 },
  { ...triple, x: 2 },
  { ...triple, y: 1 },
  { ...triple, x: 0.5 },
])('rejects a seat outside the integer grid at ($x, $y)', (seat) => {
  expect(() => labelSeats({ gridRows: 1, gridCols: 4, seats: [seat] }, widths)).toThrow(
    'grid bounds',
  );
});
