import type { Knex } from 'knex';
import type { ScheduleVersion, ScheduleVersions } from '@/modules/showtimes';

export class ScheduleVersionsReader implements ScheduleVersions {
  async lockVersions(trx: Knex.Transaction, ids: readonly string[]) {
    if (!ids.length) return new Map<string, ScheduleVersion>();
    const locked = await trx('movies')
      .whereIn('id', trx('movie_versions').select('movie_id').whereIn('id', ids))
      .orderBy('id')
      .forShare()
      .pluck<string[]>('id');
    return this.findVersions(trx, ids, locked);
  }

  async findVersions(trx: Knex.Transaction, ids: readonly string[], locked?: string[]) {
    const query = trx('movie_versions as v')
      .join('movies as m', 'm.id', 'v.movie_id')
      .whereIn('v.id', ids);
    if (locked) query.whereIn('m.id', locked).forShare();
    const rows = await query
      .orderBy('v.id')
      .select<(ScheduleVersion & { id: string })[]>(
        'v.id',
        'v.movie_id as movieId',
        'v.dimension',
        'v.experience',
        'm.duration_minutes as durationMinutes',
        trx.raw("(m.status='published') AS published"),
        trx.raw("(v.status='active') AS active"),
      );
    return new Map(rows.map(({ id, ...version }) => [id, version]));
  }
}
