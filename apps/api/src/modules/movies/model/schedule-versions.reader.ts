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
    const rows = await trx('movie_versions as v')
      .join('movies as m', 'm.id', 'v.movie_id')
      .whereIn('v.id', ids)
      .whereIn('m.id', locked)
      .orderBy('v.id')
      .forShare()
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
