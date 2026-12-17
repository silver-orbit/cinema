import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { ScheduleRoom, ScheduleRooms, ScheduleSeatType } from '@/modules/showtimes';

export class ScheduleRoomsReader implements ScheduleRooms {
  async lockRooms(trx: Knex.Transaction, ids: readonly string[], cinemaId?: string) {
    const result = new Map<string, ScheduleRoom>();
    if (!ids.length) return result;
    // Layout publication takes the room's update lock. Read the current layout
    // in a new statement after acquiring our share lock to see the winner.
    const parents = trx('cinemas').whereIn(
      'id',
      trx('rooms').select('cinema_id').whereIn('id', ids),
    );
    if (cinemaId) parents.where({ id: cinemaId });
    const locked = await parents.orderBy('id').forShare().pluck<string[]>('id');
    if (!locked.length) return result;
    const query = trx('rooms as r')
      .join('cinemas as c', 'c.id', 'r.cinema_id')
      .whereIn('r.id', ids)
      .whereIn('c.id', locked);
    const rooms = await query
      .orderBy('r.id')
      .forShare()
      .select<(Omit<ScheduleRoom, 'layoutId' | 'seatTypes'> & { id: string })[]>(
        'r.id',
        'r.cinema_id as cinemaId',
        'r.experiences',
        'r.supports_3d as supports3D',
        trx.raw("(r.status='active' AND c.status='active') AS active"),
      );
    for (const { id, ...room } of rooms) result.set(id, { ...room, layoutId: null, seatTypes: [] });
    if (!result.size) return result;
    const layouts = await trx('room_layouts')
      .whereIn('room_id', [...result.keys()])
      .where('status', 'published')
      .orderBy('id')
      .forShare()
      .select<{ id: string; roomId: string }[]>('id', 'room_id as roomId');
    const byLayout = new Map<string, ScheduleRoom>();
    for (const { id, roomId } of layouts) {
      const room = result.get(roomId)!;
      room.layoutId = id;
      byLayout.set(id, room);
    }
    if (!byLayout.size) return result;
    const types = await this.seatTypesByLayout(trx, [...byLayout.keys()], false);
    for (const [id, seats] of types) byLayout.get(id)!.seatTypes = seats;
    return result;
  }

  async seatTypesByLayout(trx: Knex.Transaction, ids: readonly string[], publicOnly: boolean) {
    const result = new Map<string, ScheduleSeatType[]>();
    if (!ids.length) return result;
    const query = trx('seats as s')
      .join('seat_types as t', 't.code', 's.seat_type_code')
      .whereIn('s.layout_id', ids)
      .where('s.status', 'active');
    if (publicOnly)
      query
        .join('room_layouts as l', 'l.id', 's.layout_id')
        .join('rooms as r', 'r.id', 'l.room_id')
        .join('cinemas as c', 'c.id', 'r.cinema_id')
        .where({ 'r.status': 'active', 'c.status': 'active' });
    const rows = await query
      .orderBy('t.code')
      .distinct<(ScheduleSeatType & { layoutId: string })[]>(
        's.layout_id as layoutId',
        't.code',
        't.max_occupancy as maxOccupancy',
      );
    for (const { layoutId, ...seat } of rows) {
      const types = result.get(layoutId) ?? [];
      types.push(seat);
      result.set(layoutId, types);
    }
    return result;
  }

  /** Version numbers of any layouts, retired ones included, keyed by layout id. */
  async layoutVersions(db: Db, ids: readonly string[]) {
    if (!ids.length) return new Map<string, number>();
    const rows = await db('room_layouts')
      .whereIn('id', ids)
      .select<{ id: string; version: number }[]>('id', 'version');
    return new Map(rows.map((row) => [row.id, row.version]));
  }
}
