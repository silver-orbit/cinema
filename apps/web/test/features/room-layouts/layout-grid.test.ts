import { describe, expect, it } from 'vitest';
import {
  applyBrush,
  fits,
  intersects,
  previewResize,
  serialize,
  snapshot,
  type Brush,
  type Seat,
} from '@/features/room-layouts/layout-grid';

const grid = { rows: 3, cols: 5 };
const STANDARD: Brush = { kind: 'seat', seatTypeCode: 'STANDARD', width: 1 };
const VIP: Brush = { kind: 'seat', seatTypeCode: 'VIP', width: 1 };
const COUPLE: Brush = { kind: 'seat', seatTypeCode: 'COUPLE', width: 2 };
const AISLE: Brush = { kind: 'aisle' };

describe('layout-grid', () => {
  it('intersects detects overlap between a seat and a brushed interval', () => {
    const seat: Seat = { x: 1, y: 0, seatTypeCode: 'COUPLE', width: 2 };
    expect(intersects(seat, { x: 0, y: 0 }, 1)).toBe(false);
    expect(intersects(seat, { x: 1, y: 0 }, 1)).toBe(true);
    expect(intersects(seat, { x: 2, y: 0 }, 1)).toBe(true);
    expect(intersects(seat, { x: 0, y: 0 }, 2)).toBe(true); // brush spans into the seat
    expect(intersects(seat, { x: 1, y: 1 }, 1)).toBe(false);
  });

  it('fits rejects wide brushes that would leave the grid', () => {
    expect(fits(grid, { x: 4, y: 0 }, 1)).toBe(true);
    expect(fits(grid, { x: 3, y: 0 }, 2)).toBe(true);
    expect(fits(grid, { x: 4, y: 0 }, 2)).toBe(false);
  });

  it('paints each seat type and keeps anchors left-aligned', () => {
    let seats: Seat[] = [];
    seats = applyBrush(seats, grid, { x: 0, y: 0 }, STANDARD);
    seats = applyBrush(seats, grid, { x: 1, y: 0 }, VIP);
    seats = applyBrush(seats, grid, { x: 2, y: 0 }, COUPLE);
    expect(seats).toEqual([
      { x: 0, y: 0, seatTypeCode: 'STANDARD', width: 1 },
      { x: 1, y: 0, seatTypeCode: 'VIP', width: 1 },
      { x: 2, y: 0, seatTypeCode: 'COUPLE', width: 2 },
    ]);
  });

  it('replaces every seat the new seat overlaps, including tails', () => {
    let seats: Seat[] = [{ x: 2, y: 0, seatTypeCode: 'COUPLE', width: 2 }];
    // Paint STANDARD on the couple's tail cell → couple is removed.
    seats = applyBrush(seats, grid, { x: 3, y: 0 }, STANDARD);
    expect(seats).toEqual([{ x: 3, y: 0, seatTypeCode: 'STANDARD', width: 1 }]);
  });

  it('painting on a wide seat tail replaces it at the anchor', () => {
    let seats: Seat[] = [{ x: 2, y: 0, seatTypeCode: 'COUPLE', width: 2 }];
    seats = applyBrush(seats, grid, { x: 2, y: 0 }, STANDARD);
    expect(seats).toEqual([{ x: 2, y: 0, seatTypeCode: 'STANDARD', width: 1 }]);
  });

  it('aisle on any cell of a wide seat removes it', () => {
    let seats: Seat[] = [{ x: 1, y: 0, seatTypeCode: 'COUPLE', width: 2 }];
    seats = applyBrush(seats, grid, { x: 2, y: 0 }, AISLE);
    expect(seats).toEqual([]);
  });

  it('aisle leaves non-intersecting seats untouched', () => {
    const seats: Seat[] = [{ x: 0, y: 0, seatTypeCode: 'STANDARD', width: 1 }];
    const next = applyBrush(seats, grid, { x: 3, y: 1 }, AISLE);
    expect(next).toEqual(seats);
  });

  it('is a no-op outside the grid (same array returned)', () => {
    const seats: Seat[] = [];
    expect(applyBrush(seats, grid, { x: 5, y: 0 }, STANDARD)).toBe(seats);
    expect(applyBrush(seats, grid, { x: 0, y: -1 }, AISLE)).toBe(seats);
    expect(applyBrush(seats, grid, { x: 4, y: 0 }, COUPLE)).toBe(seats);
  });

  it('a seat that does not fit does not remove overlapped seats', () => {
    const seats: Seat[] = [{ x: 4, y: 0, seatTypeCode: 'STANDARD', width: 1 }];
    expect(applyBrush(seats, grid, { x: 4, y: 0 }, COUPLE)).toBe(seats);
  });

  it('previewResize counts removed seats and keeps the rest', () => {
    const seats: Seat[] = [
      { x: 0, y: 0, seatTypeCode: 'STANDARD', width: 1 },
      { x: 3, y: 0, seatTypeCode: 'COUPLE', width: 2 }, // tail at x=4
      { x: 0, y: 2, seatTypeCode: 'STANDARD', width: 1 },
    ];
    const { remaining, removedCount } = previewResize(seats, { rows: 2, cols: 4 });
    expect(removedCount).toBe(2); // couple tail at 4, seat at y=2
    expect(remaining).toEqual([{ x: 0, y: 0, seatTypeCode: 'STANDARD', width: 1 }]);
  });

  it('serialize sorts by row then column and only emits DTO fields', () => {
    const seats: Seat[] = [
      { x: 2, y: 1, seatTypeCode: 'VIP', width: 1 },
      { x: 0, y: 0, seatTypeCode: 'STANDARD', width: 1 },
      { x: 0, y: 1, seatTypeCode: 'COUPLE', width: 2 },
    ];
    expect(serialize(seats)).toEqual([
      { x: 0, y: 0, seatTypeCode: 'STANDARD' },
      { x: 0, y: 1, seatTypeCode: 'COUPLE' },
      { x: 2, y: 1, seatTypeCode: 'VIP' },
    ]);
  });

  it('snapshot ignores paint order so dirty checks are stable', () => {
    const a: Seat[] = [
      { x: 0, y: 0, seatTypeCode: 'STANDARD', width: 1 },
      { x: 1, y: 0, seatTypeCode: 'VIP', width: 1 },
    ];
    const b: Seat[] = [...a].reverse();
    expect(snapshot(grid, a)).toBe(snapshot(grid, b));
    expect(snapshot({ rows: 3, cols: 6 }, a)).not.toBe(snapshot(grid, a));
  });
});
