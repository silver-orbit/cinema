import { randomInt } from 'node:crypto';
import type { Knex } from 'knex';
import type { OrderTickets } from '@/modules/orders';
import type { TicketsRepository } from '../model/tickets.repository';

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export class TicketsService implements OrderTickets {
  constructor(private readonly tickets: TicketsRepository) {}

  forOrder(trx: Knex.Transaction, orderId: string) {
    return this.tickets.forOrder(trx, orderId);
  }

  async issueForOrder(trx: Knex.Transaction, orderId: string, seatIds: readonly string[]) {
    let issued = await this.forOrder(trx, orderId);
    for (let attempt = 0; attempt < 3; attempt++) {
      const present = new Set(issued.map((t) => t.seatId));
      const missing = seatIds.filter((id) => !present.has(id));
      if (!missing.length) break;
      for (const id of missing) {
        const code = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
          '',
        );
        await this.tickets.insert(trx, orderId, id, code);
      }
      issued = await this.forOrder(trx, orderId);
    }
    return issued;
  }
}
