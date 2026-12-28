export type SeatPosition = {
  id: string;
  x: number;
  y: number;
  width: number;
  maxOccupancy: number;
};

/** Leave broken seats out of `seats`: like an aisle, they split a row into separate segments. */
export function rowSegments<T extends SeatPosition>(seats: readonly T[]): T[][] {
  const segments: T[][] = [];
  let previous: T | undefined;
  for (const seat of [...seats].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const adjacent = previous && previous.y === seat.y && previous.x + previous.width === seat.x;
    if (adjacent) segments.at(-1)!.push(seat);
    else segments.push([seat]);
    previous = seat;
  }
  return segments;
}

/** Single seats that `after` leaves alone and `before` did not. A lone couple seat is fine. */
export function newOrphanSeats(
  seats: readonly SeatPosition[],
  before: ReadonlySet<string>,
  after: ReadonlySet<string>,
): string[] {
  const segments = rowSegments(seats);
  const existing = new Set(orphanSeats(segments, before));
  return orphanSeats(segments, after).filter((id) => !existing.has(id));
}

function orphanSeats(segments: readonly SeatPosition[][], occupied: ReadonlySet<string>) {
  return segments.flatMap((segment) =>
    segment
      .filter((seat, index) => {
        const isFree = (neighbor?: SeatPosition) => !!neighbor && !occupied.has(neighbor.id);
        return (
          seat.maxOccupancy === 1 &&
          isFree(seat) &&
          !isFree(segment[index - 1]) &&
          !isFree(segment[index + 1])
        );
      })
      .map((seat) => seat.id),
  );
}
