import { MAX_CONCESSION_QUANTITY, MAX_ORDER_CONCESSIONS, MAX_ORDER_SEATS } from '@repo/contracts';
import type { OrderLines } from './orders.model';

const MAX_VND = 2_147_483_647;
export function orderTotal({ seats, concessions }: OrderLines) {
  if (!seats.length || seats.length > MAX_ORDER_SEATS) throw new RangeError('Invalid seat count');
  if (concessions.length > MAX_ORDER_CONCESSIONS) throw new RangeError('Too many concessions');
  let total = 0;
  function add(unit: number, quantity: number) {
    if (
      !Number.isInteger(unit) ||
      unit < 0 ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_CONCESSION_QUANTITY
    )
      throw new RangeError('Invalid line amount or quantity');
    total += unit * quantity;
    if (total > MAX_VND) throw new RangeError('Order total exceeds VND limit');
  }
  for (const seat of seats) add(seat.unitAmount, 1);
  for (const product of concessions) add(product.unitAmount, product.quantity);
  return total;
}
