import type { Knex } from 'knex';
export type PublishedLayout = {
  layoutId: string;
  version: number;
  seatCount: number;
  capacity: number;
};

export interface PublishedLayouts {
  with(trx: Knex.Transaction): PublishedLayouts;
  /** Keyed by room id. Counts only usable seats of the current published layout. */
  byRoomIds(roomIds: readonly string[]): Promise<Map<string, PublishedLayout>>;
}
