import { describe, expect, it } from 'vitest';
import type { TicketHolder } from '@/modules/tickets';
import {
  canIssue,
  decideVerification,
  ticketStatus,
  type VerifiedTicket,
  type VerifierScope,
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
  movieTitle: 'Movie',
  cinemaName: 'Cinema',
  roomName: 'Room',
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
  issuedAt: new Date('2026-12-24T00:00:00Z'),
  checkedInAt: null,
  ticketCode: 'ABCDEFGH23456789',
  movieTitle: 'Movie',
  cinemaName: 'Cinema',
  roomName: 'Room',
  startAt: new Date('2026-12-26T13:00:00Z'),
};
const screening = {
  cinemaId: 'c1',
  startAt: ticket.startAt,
  endAt: new Date('2026-12-26T15:00:00Z'),
};
const decide = (value: VerifiedTicket, scope: VerifierScope, now = '2026-12-26T12:30:00Z') =>
  decideVerification(value, screening, scope, new Date(now));

describe('ticketStatus', () => {
  it('is issued while the order is paid and the seat is held', () => {
    expect(ticketStatus(holder, seat, null)).toBe('issued');
  });

  it('is checked in after a scan', () => {
    expect(ticketStatus(holder, seat, new Date())).toBe('checked_in');
  });

  it.each([
    ['a cancelled order', { ...holder, status: 'cancelled' as const }, seat],
    ['an order without paidAt', { ...holder, paidAt: null }, seat],
    ['a released seat', holder, { ...seat, released: true }],
    ['a missing seat line', holder, undefined],
  ])('is cancelled for %s', (_case, owner, line) => {
    expect(ticketStatus(owner, line, null)).toBe('cancelled');
    expect(ticketStatus(owner, line, new Date())).toBe('cancelled');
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
    expect(decide(ticket, { cinemaId: 'c1', showtimeId: 'st1' })).toEqual({
      result: 'valid',
      ticket,
    });
  });

  it('lets a chain-wide admin check any cinema', () => {
    expect(decide(ticket, { cinemaId: null }).result).toBe('valid');
  });

  it('hides every detail from staff of another cinema, even for a cancelled ticket', () => {
    const cancelled = { ...ticket, status: 'cancelled' as const };
    expect(decide(cancelled, { cinemaId: 'c2' })).toEqual({
      result: 'wrong_cinema',
    });
  });

  it('reports cancelled before the wrong screening', () => {
    const cancelled = { ...ticket, status: 'cancelled' as const };
    expect(decide(cancelled, { cinemaId: 'c1', showtimeId: 'other' }).result).toBe('cancelled');
  });

  it('flags a valid ticket for another screening of the same cinema', () => {
    expect(decide(ticket, { cinemaId: 'c1', showtimeId: 'other' })).toEqual({
      result: 'wrong_showtime',
      ticket,
    });
  });

  it('reports a used ticket before the wrong screening or time', () => {
    const used = { ...ticket, status: 'checked_in' as const, checkedInAt: new Date() };
    expect(
      decide(used, { cinemaId: 'c1', showtimeId: 'other' }, '2026-12-26T23:00:00Z').result,
    ).toBe('already_used');
  });

  it.each([
    ['one millisecond before the door opens', '2026-12-26T11:59:59.999Z', 'too_early'],
    ['exactly 60 minutes before the start', '2026-12-26T12:00:00.000Z', 'valid'],
    ['after the start', '2026-12-26T13:30:00.000Z', 'valid'],
    ['one millisecond before the end', '2026-12-26T14:59:59.999Z', 'valid'],
    ['exactly at the end', '2026-12-26T15:00:00.000Z', 'ended'],
  ])('%s', (_case, now, result) => {
    expect(decide(ticket, { cinemaId: 'c1' }, now).result).toBe(result);
  });
});
