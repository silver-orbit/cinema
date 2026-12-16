import type { Db } from '@repo/backend/database';
import type { PublishedLayout } from './layout.model';

type LayoutRow = PublishedLayout & { roomId: string };

export class LayoutRepository {
  constructor(private readonly db: Db) {}

  async findPublishedByRoomIds(
    roomIds: readonly string[],
    db: Db = this.db,
  ): Promise<Map<string, PublishedLayout>> {
    if (!roomIds.length) return new Map();

    const rows = await db('room_layouts as layout')
      .leftJoin('seats as seat', 'seat.layout_id', 'layout.id')
      .leftJoin('seat_types as type', 'type.code', 'seat.seat_type_code')
      .where('layout.status', 'published')
      .whereIn('layout.room_id', roomIds)
      .groupBy('layout.id')
      .select<LayoutRow[]>(
        'layout.room_id as roomId',
        'layout.id as layoutId',
        'layout.version',
        db.raw(`(count(*) FILTER (WHERE seat.status = 'active'))::int AS "seatCount"`),
        db.raw(
          `coalesce(sum(type.max_occupancy) FILTER (WHERE seat.status = 'active'), 0)::int AS capacity`,
        ),
      );
    return new Map(rows.map(({ roomId, ...layout }) => [roomId, layout]));
  }
}
