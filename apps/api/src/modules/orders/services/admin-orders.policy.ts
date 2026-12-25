import type { TicketStatus } from '@repo/contracts';
import type { OrderDetail } from '../model/orders.model';
import type { IssuedSeat, ProcessedRefund } from './orders.ports';

/** What can happen to an order, in the order it happens when two events share a time. */
export const TIMELINE_EVENTS = [
  'created',
  'confirmed',
  'paid',
  'concessions_collected',
  'ticket_checked_in',
  'cancelled',
  'refund_requested',
  'refund_completed',
] as const;
export type TimelineEventType = (typeof TIMELINE_EVENTS)[number];
/** `by` is the staff account, or null when the customer or the system did it. */
export type TimelineEvent = { type: TimelineEventType; at: Date; by: string | null };

type TimelineOrder = Pick<
  OrderDetail,
  | 'createdAt'
  | 'confirmedAt'
  | 'paidAt'
  | 'cancelledAt'
  | 'concessionsCollectedAt'
  | 'concessionsCollectedBy'
>;

/** Built from the saved times, oldest first. An order that expired has no time for it. */
export function orderTimeline(
  order: TimelineOrder,
  tickets: readonly Pick<IssuedSeat, 'checkedInAt' | 'checkedInBy'>[],
  refunds: readonly Pick<ProcessedRefund, 'createdAt' | 'completedAt' | 'processedBy'>[],
): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const add = (type: TimelineEventType, at: Date | null, by: string | null = null) => {
    if (at) events.push({ type, at, by });
  };
  add('created', order.createdAt);
  add('confirmed', order.confirmedAt);
  add('paid', order.paidAt);
  add('cancelled', order.cancelledAt);
  add('concessions_collected', order.concessionsCollectedAt, order.concessionsCollectedBy);
  for (const ticket of tickets) add('ticket_checked_in', ticket.checkedInAt, ticket.checkedInBy);
  for (const refund of refunds) {
    add('refund_requested', refund.createdAt);
    add('refund_completed', refund.completedAt, refund.processedBy);
  }
  return events.sort(
    (a, b) =>
      a.at.getTime() - b.at.getTime() ||
      TIMELINE_EVENTS.indexOf(a.type) - TIMELINE_EVENTS.indexOf(b.type),
  );
}

/** Same rule as the door: a cancelled order or a released seat voids the ticket, even a used one. */
export function adminTicketStatus(
  order: Pick<OrderDetail, 'status'>,
  released: boolean,
  checkedInAt: Date | null,
): TicketStatus {
  if (order.status !== 'paid' || released) return 'cancelled';
  return checkedInAt ? 'checked_in' : 'issued';
}
