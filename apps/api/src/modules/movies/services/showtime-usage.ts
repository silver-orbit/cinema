import type { Knex } from 'knex';
import type { ShowtimeUsage } from '@/modules/showtimes';

export interface MovieShowtimeUsage {
  with(trx: Knex.Transaction): MovieShowtimeUsage;
  byMovieIds(ids: readonly string[]): Promise<Map<string, ShowtimeUsage>>;
  byVersionIds(ids: readonly string[]): Promise<Map<string, ShowtimeUsage>>;
}
