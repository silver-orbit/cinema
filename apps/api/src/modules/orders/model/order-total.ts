import { countPortions, MAX_ORDER_PORTIONS, MAX_ORDER_SEATS } from '@repo/contracts';
import { MAX_PAYMENT_AMOUNT_VND } from '@repo/backend';
import type { OrderLines } from './orders.model';

export class OrderTotalError extends RangeError {}

export function orderTotal({ seats, concessions }: OrderLines) {
  if (!seats.length || seats.length > MAX_ORDER_SEATS)
    throw new OrderTotalError('Invalid seat count');
  if (countPortions(concessions) > MAX_ORDER_PORTIONS)
    throw new OrderTotalError('Too many concessions');
  let total = 0;
  function add(unit: number, quantity: number) {
    if (!Number.isInteger(unit) || unit < 0 || !Number.isInteger(quantity) || quantity < 1)
      throw new OrderTotalError('Invalid line amount or quantity');
    total += unit * quantity;
    if (total > MAX_PAYMENT_AMOUNT_VND) throw new OrderTotalError('Order total exceeds VND limit');
  }
  for (const seat of seats) add(seat.unitAmount, 1);
  for (const product of concessions) add(product.unitAmount, product.quantity);
  return total;
}
