import { bookingDates, listAdminOrdersQuerySchema } from '@/modules/orders/http/admin-orders.dto';
import { adminTicketStatus, orderTimeline } from '@/modules/orders/services/admin-orders.policy';
import { describe, expect, it } from 'vitest';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 3, minute));

describe('orderTimeline', () => {
  const created = {
    createdAt: at(0),
    confirmedAt: null,
    paidAt: null,
    cancelledAt: null,
    concessionsCollectedAt: null,
    concessionsCollectedBy: null,
  };

  it('has only the events that happened', () => {
    expect(orderTimeline(created, [{ checkedInAt: null, checkedInBy: null }], [])).toEqual([
      { type: 'created', at: at(0), by: null },
    ]);
  });

  it('sorts by time and names who did it', () => {
    const order = {
      ...created,
      confirmedAt: at(1),
      paidAt: at(2),
      concessionsCollectedAt: at(9),
      concessionsCollectedBy: 'counter',
    };
    const tickets = [
      { checkedInAt: at(10), checkedInBy: 'door' },
      { checkedInAt: at(8), checkedInBy: 'door' },
    ];
    expect(orderTimeline(order, tickets, []).map(({ type, by }) => [type, by])).toEqual([
      ['created', null],
      ['confirmed', null],
      ['paid', null],
      ['ticket_checked_in', 'door'],
      ['concessions_collected', 'counter'],
      ['ticket_checked_in', 'door'],
    ]);
  });

  it('puts a cancellation before the refund opened at the same moment', () => {
    const refunds = [
      { createdAt: at(5), completedAt: at(7), processedBy: 'admin' },
      { createdAt: at(6), completedAt: null, processedBy: null },
    ];
    const order = { ...created, confirmedAt: at(1), paidAt: at(2), cancelledAt: at(5) };
    expect(
      orderTimeline(order, [], refunds)
        .slice(3)
        .map(({ type, by }) => [type, by]),
    ).toEqual([
      ['cancelled', null],
      ['refund_requested', null],
      ['refund_requested', null],
      ['refund_completed', 'admin'],
    ]);
  });
});

it('voids tickets of a cancelled order or released seat, even used ones', () => {
  expect(adminTicketStatus({ status: 'paid' }, false, null)).toBe('issued');
  expect(adminTicketStatus({ status: 'paid' }, false, at(0))).toBe('checked_in');
  expect(adminTicketStatus({ status: 'paid' }, true, at(0))).toBe('cancelled');
  expect(adminTicketStatus({ status: 'cancelled' }, false, at(0))).toBe('cancelled');
});

describe('booking dates', () => {
  const accepts = (query: object) => listAdminOrdersQuerySchema.safeParse(query).success;

  it('allows 31 days but not 32', () => {
    expect(accepts({ from: '2026-12-01', to: '2026-12-31' })).toBe(true);
    expect(accepts({ from: '2026-12-01', to: '2027-01-01' })).toBe(false);
  });

  it('rejects a reversed range and a single date', () => {
    expect(accepts({ from: '2026-12-02', to: '2026-12-01' })).toBe(false);
    expect(accepts({ from: '2026-12-02' })).toBe(false);
    expect(accepts({ to: '2026-12-02' })).toBe(false);
  });

  it('defaults to seven days including today', () => {
    expect(bookingDates({}, '2027-01-03')).toEqual({ from: '2026-12-28', to: '2027-01-03' });
  });
});
