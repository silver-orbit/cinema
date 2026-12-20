import type { ShowtimeUsage } from '@/modules/showtimes';
import type { Knex } from 'knex';

export interface MovieShowtimeUsage {
  byMovieIds(trx: Knex.Transaction, ids: readonly string[]): Promise<Map<string, ShowtimeUsage>>;
  byVersionIds(trx: Knex.Transaction, ids: readonly string[]): Promise<Map<string, ShowtimeUsage>>;
}
