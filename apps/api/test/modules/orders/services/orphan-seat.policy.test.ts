import {
  compareOrphanSeatStates,
  findOrphanSeatViolations,
  rowSegments,
  type OrphanPolicySeat,
} from '@/modules/orders/services/orphan-seat.policy';
import { describe, expect, it } from 'vitest';

function makeSeat(
  id: string,
  x: number,
  y = 0,
  opts: Partial<Pick<OrphanPolicySeat, 'width' | 'maxOccupancy' | 'active'>> = {},
): OrphanPolicySeat {
  return {
    id,
    x,
    y,
    width: opts.width ?? 1,
    maxOccupancy: opts.maxOccupancy ?? 1,
    active: opts.active ?? true,
  };
}

function contiguousRow(prefix: string, count: number, y = 0): OrphanPolicySeat[] {
  return Array.from({ length: count }, (_, index) => makeSeat(`${prefix}${index + 1}`, index, y));
}

describe('orphan-seat.policy', () => {
  it('flags a single empty seat left between two occupied blocks', () => {
    const seats = contiguousRow('A', 5);
    const violations = findOrphanSeatViolations({
      seats,
      otherOccupied: new Set(['A1', 'A2']),
      selectedSeatIds: new Set(['A4', 'A5']),
    });
    expect(violations).toEqual(['A3']);
  });

  it('flags single empty seats left against the left or right row edge', () => {
    const seats = contiguousRow('A', 5);
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(),
        selectedSeatIds: new Set(['A2']),
      }),
    ).toEqual(['A1']);
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(),
        selectedSeatIds: new Set(['A4']),
      }),
    ).toEqual(['A5']);
  });

  it('allows selections that leave two or more contiguous seats or fill the edge cleanly', () => {
    const seats = contiguousRow('A', 5);
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(),
        selectedSeatIds: new Set(['A1', 'A2']),
      }),
    ).toEqual([]);
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(['A1', 'A2']),
        selectedSeatIds: new Set(['A3', 'A4', 'A5']),
      }),
    ).toEqual([]);
  });

  it('treats aisles as separate row segments', () => {
    const seats = [
      makeSeat('A1', 0),
      makeSeat('A2', 1),
      // aisle at x = 2
      makeSeat('A3', 3),
      makeSeat('A4', 4),
    ];
    expect(rowSegments(seats).map((seg) => seg.map((s) => s.id))).toEqual([
      ['A1', 'A2'],
      ['A3', 'A4'],
    ]);
    // Filling left segment leaves right segment intact
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(),
        selectedSeatIds: new Set(['A1', 'A2']),
      }),
    ).toEqual([]);
    // Leaving a single seat beside the aisle is an orphan inside that segment
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(['A1', 'A2']),
        selectedSeatIds: new Set(['A4']),
      }),
    ).toEqual(['A3']);
  });

  it('handles multi-cell couple seats without flagging a lone couple seat as an orphan', () => {
    const seats = [
      makeSeat('A1', 0, 0, { width: 1, maxOccupancy: 1 }),
      makeSeat('A2', 1, 0, { width: 2, maxOccupancy: 2 }),
      makeSeat('A3', 3, 0, { width: 1, maxOccupancy: 1 }),
    ];
    // Couple seat A2 left alone between A1 and A3 is valid (maxOccupancy === 2)
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(['A1']),
        selectedSeatIds: new Set(['A3']),
      }),
    ).toEqual([]);
    // Selecting couple seat A2 isolates single seats A1 and A3 on both sides
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(),
        selectedSeatIds: new Set(['A2']),
      }),
    ).toEqual(['A1', 'A3']);
  });

  it('treats inactive or broken seats as segment boundaries', () => {
    const seats = [
      makeSeat('A1', 0),
      makeSeat('A2', 1, 0, { active: false }),
      makeSeat('A3', 2),
      makeSeat('A4', 3),
    ];
    // A1 is already isolated by broken seat A2 before the selection
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(),
        selectedSeatIds: new Set(['A3', 'A4']),
      }),
    ).toEqual([]);
    // Selecting A4 leaves A3 isolated against broken seat A2
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(),
        selectedSeatIds: new Set(['A4']),
      }),
    ).toEqual(['A3']);
  });

  it('does not penalize pre-existing orphan gaps while still catching newly created ones', () => {
    const seats = contiguousRow('A', 5);
    // A1 is already orphaned by A2; taking A3-A5 introduces no new orphan
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(['A2']),
        selectedSeatIds: new Set(['A3', 'A4', 'A5']),
      }),
    ).toEqual([]);
    // Taking A4-A5 leaves A3 newly orphaned, while pre-existing A1 is not reported
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(['A2']),
        selectedSeatIds: new Set(['A4', 'A5']),
      }),
    ).toEqual(['A3']);
  });

  it('accounts for both released and retained seats when editing an order', () => {
    const seats = contiguousRow('A', 5);
    // Order currently holds A2-A3 next to A1; releasing A2 while keeping A3 and adding A4 orphans A2 and A5
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(['A1']),
        ownSeatIds: new Set(['A2', 'A3']),
        selectedSeatIds: new Set(['A3', 'A4']),
      }),
    ).toEqual(['A2', 'A5']);
    // Releasing A2 while taking A3-A5 still orphans A2
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(['A1']),
        ownSeatIds: new Set(['A2', 'A3']),
        selectedSeatIds: new Set(['A3', 'A4', 'A5']),
      }),
    ).toEqual(['A2']);
    // Dropping A3 while keeping A2 leaves A3-A5 (3 contiguous seats), which is valid
    expect(
      findOrphanSeatViolations({
        seats,
        otherOccupied: new Set(['A1']),
        ownSeatIds: new Set(['A2', 'A3']),
        selectedSeatIds: new Set(['A2']),
      }),
    ).toEqual([]);
  });

  it('returns violations across multiple rows in deterministic (y, x) order regardless of input order', () => {
    const seats = [...contiguousRow('B', 4, 1), ...contiguousRow('A', 4, 0)].reverse();
    const violations = compareOrphanSeatStates(seats, new Set(), new Set(['B2', 'A3']));
    expect(violations).toEqual(['A4', 'B1']);
  });
});
