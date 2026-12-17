import type { Dimension, Experience } from '@repo/contracts';
import type { Knex } from 'knex';
import type { ScheduleRooms, ScheduleSeatType, ScheduleVersions } from '../services/schedule-ports';

type Coverage = { cinemaId: string | null; from: string; to: string | null };
type Row = { id: string; cinemaId: string; showDate: string; layoutId: string; versionId: string };

/** Screenings a price change could leave without a price: published and still selling. */
export class OnSaleScreeningsReader {
  constructor(
    private readonly rooms: Pick<ScheduleRooms, 'seatTypesByLayout'>,
    private readonly versions: Pick<ScheduleVersions, 'findVersions'>,
  ) {}

  async within(trx: Knex.Transaction, coverages: readonly Coverage[]) {
    if (!coverages.length) return [];
    const rows = await trx('showtimes')
      .where('status', 'published')
      .whereRaw('sales_close_at > statement_timestamp()')
      .where((any) => {
        for (const { cinemaId, from, to } of coverages)
          any.orWhere((q) => {
            if (cinemaId) q.where('cinema_id', cinemaId);
            q.where('show_date', '>=', from);
            if (to) q.where('show_date', '<=', to);
          });
      })
      .orderBy([{ column: 'show_date' }, { column: 'id' }])
      .select<Row[]>(
        'id',
        'cinema_id as cinemaId',
        'show_date as showDate',
        'layout_id as layoutId',
        'movie_version_id as versionId',
      );
    if (!rows.length) return [];

    const [seatTypes, versions] = await Promise.all([
      this.rooms.seatTypesByLayout(trx, [...new Set(rows.map((r) => r.layoutId))], false),
      this.versions.findVersions(trx, [...new Set(rows.map((r) => r.versionId))]),
    ]);
    return rows.map(({ layoutId, versionId, ...row }) => {
      const version = versions.get(versionId)!;
      return {
        ...row,
        dimension: version.dimension as Dimension,
        experience: version.experience as Experience,
        seatTypes: seatTypes.get(layoutId) ?? ([] as ScheduleSeatType[]),
      };
    });
  }
}
