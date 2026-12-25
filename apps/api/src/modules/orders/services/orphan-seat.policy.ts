export type OrphanPolicySeat = {
  id: string;
  x: number;
  y: number;
  width: number;
  maxOccupancy: number;
  active: boolean;
};

export type OrphanSeatCheckInput = {
  seats: readonly OrphanPolicySeat[];
  /** Seats held or sold by other active orders. */
  otherOccupied: ReadonlySet<string>;
  /** Seats currently held by the order being edited (empty on create). */
  ownSeatIds?: ReadonlySet<string>;
  /** Target seat selection to validate. */
  selectedSeatIds: ReadonlySet<string>;
};

/**
 * Groups active seats by row (`y` ascending), orders each row by `x` ascending,
 * and splits segments whenever seats are not contiguous (`prev.x + prev.width !== seat.x`).
 * Inactive seats are excluded so they act as segment boundaries, matching the web seat map.
 */
export function rowSegments(seats: readonly OrphanPolicySeat[]): OrphanPolicySeat[][] {
  const byRow = new Map<number, OrphanPolicySeat[]>();
  for (const seat of seats) {
    if (!seat.active) continue;
    const row = byRow.get(seat.y);
    if (row) row.push(seat);
    else byRow.set(seat.y, [seat]);
  }
  const rows = [...byRow.entries()].sort(([ay], [by]) => ay - by);
  const segments: OrphanPolicySeat[][] = [];
  for (const [, row] of rows) {
    row.sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
    let current: OrphanPolicySeat[] = [];
    for (const seat of row) {
      const prev = current[current.length - 1];
      if (prev && prev.x + prev.width !== seat.x) {
        segments.push(current);
        current = [];
      }
      current.push(seat);
    }
    if (current.length) segments.push(current);
  }
  return segments;
}

/**
 * Single free seats (`maxOccupancy === 1`) left isolated inside a contiguous segment.
 * A lone multi-occupancy (couple) seat does not count as an orphan.
 */
function findOrphansInSegments(
  segments: readonly (readonly OrphanPolicySeat[])[],
  occupied: ReadonlySet<string>,
): string[] {
  const orphans: string[] = [];
  for (const segment of segments) {
    let run: OrphanPolicySeat[] = [];
    const flush = () => {
      if (run.length === 1 && run[0]!.maxOccupancy === 1) orphans.push(run[0]!.id);
      run = [];
    };
    for (const seat of segment) {
      if (occupied.has(seat.id)) flush();
      else run.push(seat);
    }
    flush();
  }
  return orphans;
}

/**
 * Compares occupancy states before and after a seat change and returns seat IDs
 * that become newly orphaned in deterministic `(y, x)` order.
 */
export function compareOrphanSeatStates(
  seats: readonly OrphanPolicySeat[],
  beforeOccupied: ReadonlySet<string>,
  afterOccupied: ReadonlySet<string>,
): string[] {
  const segments = rowSegments(seats);
  const after = findOrphansInSegments(segments, afterOccupied);
  if (!after.length) return after;
  const before = new Set(findOrphansInSegments(segments, beforeOccupied));
  return after.filter((id) => !before.has(id));
}

/**
 * Returns orphan seat IDs introduced by applying `selectedSeatIds` on top of `otherOccupied`.
 * Pre-existing orphans present in `otherOccupied ∪ ownSeatIds` are never penalized.
 */
export function findOrphanSeatViolations({
  seats,
  otherOccupied,
  ownSeatIds,
  selectedSeatIds,
}: OrphanSeatCheckInput): string[] {
  const beforeOccupied = new Set(otherOccupied);
  if (ownSeatIds) {
    for (const id of ownSeatIds) beforeOccupied.add(id);
  }
  const afterOccupied = new Set(otherOccupied);
  for (const id of selectedSeatIds) afterOccupied.add(id);
  return compareOrphanSeatStates(seats, beforeOccupied, afterOccupied);
}
