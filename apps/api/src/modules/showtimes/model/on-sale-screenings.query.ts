import type { PriceListCoverage } from '@/modules/pricing';
import type { Knex } from 'knex';
type Row = { id: string; cinemaId: string; showDate: string; layoutId: string; versionId: string };

export function findOnSaleScreenings(
  trx: Knex.Transaction,
  coverages: readonly PriceListCoverage[],
) {
  return trx('showtimes')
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
}
