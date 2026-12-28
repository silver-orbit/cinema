import { orderTotal, OrderTotalError } from '../model/order-total';
import type { OrderDetail, OrderLines, PricedBill } from '../model/orders.model';
import { OrderException } from '../orders.errors';

export function invalidTotal() {
  return new OrderException('ORDER.INVALID_TOTAL', 'Invalid order total or unavailable seat price');
}

function checkedTotal(lines: OrderLines) {
  try {
    return orderTotal(lines);
  } catch (error) {
    if (error instanceof OrderTotalError) throw invalidTotal();
    throw error;
  }
}

export function priceBill(lines: OrderLines): PricedBill {
  return { seats: lines.seats, concessions: lines.concessions, totalAmount: checkedTotal(lines) };
}

/** Compare by item identity, not request order or total alone. */
export function billChanged(current: OrderDetail, next: PricedBill) {
  if (
    current.totalAmount !== next.totalAmount ||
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

/** Reprice the stored selection without carrying forward its original prices. */
export function billSelection({ seats, concessions }: OrderLines) {
  return {
    seatIds: seats.map(({ seatId }) => seatId),
    concessions: concessions.map(({ concessionId, quantity }) => ({ concessionId, quantity })),
  };
}
