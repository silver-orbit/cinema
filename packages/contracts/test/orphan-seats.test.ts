import { describe, expect, it } from 'vitest';
import { newOrphanSeats, rowSegments, type SeatPosition } from '../src/orphan-seats';

const seat = (id: string, x: number, overrides: Partial<SeatPosition> = {}): SeatPosition => ({
  id,
  x,
  y: 0,
  width: 1,
  maxOccupancy: 1,
  ...overrides,
});
const row = (prefix: string, count: number, y = 0) =>
  Array.from({ length: count }, (_, x) => seat(`${prefix}${x + 1}`, x, { y }));
const ids = (...values: string[]) => new Set(values);

describe('rowSegments', () => {
  it('splits rows at aisles and joins a wide seat with the seat after it', () => {
    const seats = [
      seat('A1', 0, { width: 2, maxOccupancy: 2 }),
      seat('A2', 2),
      seat('A3', 4),
      seat('B1', 5, { y: 1 }),
    ];
    expect(rowSegments(seats).map((segment) => segment.map(({ id }) => id))).toEqual([
      ['A1', 'A2'],
      ['A3'],
      ['B1'],
    ]);
  });
});

describe('newOrphanSeats', () => {
  it.each([
    ['between two blocks', ids('A1', 'A2'), ids('A1', 'A2', 'A4', 'A5'), ['A3']],
    ['at the left edge', ids(), ids('A2'), ['A1']],
    ['at the right edge', ids(), ids('A4'), ['A5']],
  ])('flags a single seat left %s', (_, before, after, expected) => {
    expect(newOrphanSeats(row('A', 5), before, after)).toEqual(expected);
  });

  it('allows pairs and full rows', () => {
    expect(newOrphanSeats(row('A', 5), ids(), ids('A1', 'A2'))).toEqual([]);
    expect(newOrphanSeats(row('A', 2), ids(), ids('A1', 'A2'))).toEqual([]);
  });

  it('treats each side of an aisle or a broken seat separately', () => {
    const seats = [seat('A1', 0), seat('A2', 1), seat('A3', 3), seat('A4', 4)];
    expect(newOrphanSeats(seats, ids(), ids('A1', 'A2'))).toEqual([]);
    expect(newOrphanSeats(seats, ids('A1', 'A2'), ids('A1', 'A2', 'A4'))).toEqual(['A3']);
  });

  it('ignores a lone couple seat but flags the single seats around a taken one', () => {
    const seats = [seat('A1', 0), seat('A2', 1, { width: 2, maxOccupancy: 2 }), seat('A3', 3)];
    expect(newOrphanSeats(seats, ids('A1'), ids('A1', 'A3'))).toEqual([]);
    expect(newOrphanSeats(seats, ids(), ids('A2'))).toEqual(['A1', 'A3']);
  });

  it('never blames a selection for a gap that already existed', () => {
    const seats = row('A', 5);
    expect(newOrphanSeats(seats, ids('A2'), ids('A2', 'A3', 'A4', 'A5'))).toEqual([]);
    expect(newOrphanSeats(seats, ids('A2'), ids('A2', 'A4', 'A5'))).toEqual(['A3']);
  });

  it('flags seats released or passed over by an edit', () => {
    const before = ids('A1', 'A2', 'A3');
    expect(newOrphanSeats(row('A', 5), before, ids('A1', 'A3', 'A4'))).toEqual(['A2', 'A5']);
    expect(newOrphanSeats(row('A', 5), before, ids('A1', 'A2'))).toEqual([]);
  });

  it('returns seats by row and position whatever the input order', () => {
    const seats = [...row('B', 4, 1), ...row('A', 4)].reverse();
    expect(newOrphanSeats(seats, ids(), ids('B2', 'A3'))).toEqual(['A4', 'B1']);
  });
});
