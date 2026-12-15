import type { Knex } from 'knex';
import type { ShowtimeUsage } from '@/modules/showtimes';

export interface CinemaShowtimeUsage {
  with(trx: Knex.Transaction): CinemaShowtimeUsage;
  byCinemaIds(ids: readonly string[]): Promise<Map<string, ShowtimeUsage>>;
}

export interface RoomShowtimeUsage {
  with(trx: Knex.Transaction): RoomShowtimeUsage;
  byRoomIds(ids: readonly string[]): Promise<Map<string, ShowtimeUsage>>;
}
