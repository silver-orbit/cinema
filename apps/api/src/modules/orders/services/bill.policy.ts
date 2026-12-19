import type { OrderDetail, OrderLines } from '../model/orders.model';
import { orderTotal, OrderTotalError } from '../model/order-total';
import { OrderException } from '../orders.errors';

export function checkedTotal(lines: OrderLines) {
  try {
    return orderTotal(lines);
  } catch (error) {
    if (error instanceof OrderTotalError)
      throw new OrderException('ORDER.INVALID_TOTAL', 'Order exceeds the supported payment amount');
    throw error;
  }
}

/** Compare by item identity, not request order or total alone. */
export function billChanged(current: OrderDetail, next: OrderLines, total: number) {
  if (
    current.totalAmount !== total ||
    current.seats.length !== next.seats.length ||
    current.concessions.length !== next.concessions.length
  )
    return true;
  return (
    next.seats.some(
      (row) =>
        !current.seats.some(
          (old) =>
            old.seatId === row.seatId &&
            old.unitAmount === row.unitAmount &&
            old.seatLabel === row.seatLabel &&
            old.seatTypeCode === row.seatTypeCode &&
            old.maxOccupancy === row.maxOccupancy,
        ),
    ) ||
    next.concessions.some(
      (row) =>
        !current.concessions.some(
          (old) =>
            old.concessionId === row.concessionId &&
            old.quantity === row.quantity &&
            old.unitAmount === row.unitAmount &&
            old.concessionName === row.concessionName,
        ),
    )
  );
}
