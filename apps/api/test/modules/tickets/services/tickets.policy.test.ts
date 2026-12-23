import { describe, expect, it } from 'vitest';
import type { TicketHolder } from '@/modules/tickets';
import {
  canIssue,
  decideVerification,
  ticketStatus,
  type VerifiedTicket,
} from '@/modules/tickets/services/tickets.policy';

const seat = {
  seatId: 's1',
  seatLabel: 'D5',
  seatTypeCode: 'COUPLE',
  maxOccupancy: 2,
  released: false,
};
const holder: TicketHolder = {
  orderId: 'o1',
  status: 'paid',
  paidAt: new Date(),
  showtimeId: 'st1',
  seats: [seat],
};
const ticket: VerifiedTicket = {
  ticketId: 't1',
  orderId: 'o1',
  showtimeId: 'st1',
  seatLabel: 'D5',
  seatTypeCode: 'COUPLE',
  maxOccupancy: 2,
  status: 'issued',
  issuedAt: new Date().toISOString(),
};

describe('ticketStatus', () => {
  it('is issued while the order is paid and the seat is held', () => {
    expect(ticketStatus(holder, seat)).toBe('issued');
  });

  it.each([
    ['a cancelled order', { ...holder, status: 'cancelled' as const }, seat],
    ['an order without paidAt', { ...holder, paidAt: null }, seat],
    ['a released seat', holder, { ...seat, released: true }],
    ['a missing seat line', holder, undefined],
  ])('is cancelled for %s', (_case, owner, line) => {
    expect(ticketStatus(owner, line)).toBe('cancelled');
  });
});

describe('canIssue', () => {
  const second = { ...seat, seatId: 's2', seatLabel: 'D6' };
  const pair: TicketHolder = { ...holder, seats: [seat, second] };

  it('allows exactly the seats of a paid order', () => {
    expect(canIssue(pair, ['s2', 's1'])).toBe(true);
  });

  it.each([
    ['a pending order', { ...pair, status: 'pending' as const, paidAt: null }, ['s1', 's2']],
    ['a paid order without paidAt', { ...pair, paidAt: null }, ['s1', 's2']],
    ['a cancelled order', { ...pair, status: 'cancelled' as const }, ['s1', 's2']],
    ['a released seat', { ...pair, seats: [seat, { ...second, released: true }] }, ['s1', 's2']],
    ['part of the seats', pair, ['s1']],
    ['a seat not on the order', pair, ['s1', 's2', 's3']],
    ['another seat instead', pair, ['s1', 's3']],
  ])('refuses %s', (_case, owner, seatIds) => {
    expect(canIssue(owner, seatIds)).toBe(false);
  });
});

describe('decideVerification', () => {
  it('accepts a valid ticket at its cinema and screening', () => {
    expect(decideVerification(ticket, 'c1', { cinemaId: 'c1', showtimeId: 'st1' })).toEqual({
      result: 'valid',
      ticket,
    });
  });

  it('lets a chain-wide admin check any cinema', () => {
    expect(decideVerification(ticket, 'c1', { cinemaId: null }).result).toBe('valid');
  });

  it('hides every detail from staff of another cinema, even for a cancelled ticket', () => {
    const cancelled = { ...ticket, status: 'cancelled' as const };
    expect(decideVerification(cancelled, 'c1', { cinemaId: 'c2' })).toEqual({
      result: 'wrong_cinema',
    });
  });

  it('reports cancelled before the wrong screening', () => {
    const cancelled = { ...ticket, status: 'cancelled' as const };
    expect(
      decideVerification(cancelled, 'c1', { cinemaId: 'c1', showtimeId: 'other' }).result,
    ).toBe('cancelled');
  });

  it('flags a valid ticket for another screening of the same cinema', () => {
    expect(decideVerification(ticket, 'c1', { cinemaId: 'c1', showtimeId: 'other' })).toEqual({
      result: 'wrong_showtime',
      ticket,
    });
  });
});
