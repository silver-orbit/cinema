import type { Knex } from 'knex';

/** What a price list may reference: open cinemas and existing seat types. */
export class PriceListReferencesReader {
  async lockCinemas(trx: Knex.Transaction, ids: readonly string[]) {
    if (!ids.length) return new Set<string>();
    const rows = await trx('cinemas')
      .whereIn('id', [...new Set(ids)])
      .whereNot('status', 'closed')
      .orderBy('id')
      .forShare()
      .pluck<string[]>('id');
    return new Set(rows);
  }

  async lockSeatTypeCodes(trx: Knex.Transaction, codes: readonly string[]) {
    if (!codes.length) return new Set<string>();
    const rows = await trx('seat_types')
      .whereIn('code', [...new Set(codes)])
      .orderBy('code')
      .forShare()
      .pluck<string[]>('code');
    return new Set(rows);
  }
}
