import type { Db } from '@repo/backend/database';
import type { CatalogVenue, CatalogVenues } from '@/modules/showtimes';

/** The same visibility as public prices: active room and cinema, at least one active seat. */
export class CatalogVenuesReader implements CatalogVenues {
  publicLayoutIds(db: Db) {
    return db('room_layouts as l')
      .join('rooms as r', 'r.id', 'l.room_id')
      .join('cinemas as c', 'c.id', 'r.cinema_id')
      .where({ 'r.status': 'active', 'c.status': 'active' })
      .whereExists(
        db('seats as s').whereRaw('s.layout_id = l.id').where('s.status', 'active').select(1),
      )
      .select('l.id');
  }

  async venues(db: Db, roomIds: readonly string[]) {
    const result = new Map<string, CatalogVenue>();
    if (!roomIds.length) return result;
    const rows = await db('rooms as r')
      .join('cinemas as c', 'c.id', 'r.cinema_id')
      .whereIn('r.id', roomIds)
      .select<
        {
          roomId: string;
          roomName: string;
          cinemaId: string;
          cinemaName: string;
          slug: string;
          province: string;
        }[]
      >(
        'r.id as roomId',
        'r.name as roomName',
        'c.id as cinemaId',
        'c.name as cinemaName',
        'c.slug',
        'c.province',
      );
    for (const row of rows)
      result.set(row.roomId, {
        cinema: { id: row.cinemaId, name: row.cinemaName, slug: row.slug, province: row.province },
        room: { id: row.roomId, name: row.roomName },
      });
    return result;
  }
}
