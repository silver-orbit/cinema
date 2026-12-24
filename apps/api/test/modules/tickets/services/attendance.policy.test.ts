import {
  compareSeats,
  filterAttendees,
  summarizeAttendance,
  type Attendee,
} from '@/modules/tickets/services/attendance.policy';
import { describe, expect, it } from 'vitest';

const attendee = (seatLabel: string, customerName: string, checkedIn = false): Attendee => ({
  ticketId: seatLabel,
  seatLabel,
  seatTypeCode: 'STANDARD',
  customerName,
  bookingCode: 'K7M2P9XQ4T',
  checkedInAt: checkedIn ? new Date() : null,
});
const all = [
  attendee('A2', 'Nguyễn Văn Ân', true),
  attendee('A10', 'Đỗ Thị Hoa'),
  attendee('B1', 'John Smith'),
];
const seats = (rows: Attendee[]) => rows.map((row) => row.seatLabel);

describe('compareSeats', () => {
  it('follows the seat map: numbers by value and row Z before row AA', () => {
    const labels = ['AA1', 'B1', 'A10', 'Z3', 'A2', 'A1'];
    expect(labels.sort(compareSeats)).toEqual(['A1', 'A2', 'A10', 'B1', 'Z3', 'AA1']);
  });
});

describe('filterAttendees', () => {
  it.each([
    ['part of a name', 'smith', ['B1']],
    ['a name without its accents', 'nguyen van an', ['A2']],
    ['đ typed as d', 'do thi', ['A10']],
    ['a decomposed accent', 'Nguyễn'.normalize('NFD'), ['A2']],
    ['a seat in lower case', 'a10', ['A10']],
    ['a pattern character literally', '%', []],
  ])('finds %s', (_case, q, expected) => {
    expect(seats(filterAttendees(all, { q }))).toEqual(expected);
  });

  it('combines the status with the search', () => {
    expect(seats(filterAttendees(all, { status: 'checked_in' }))).toEqual(['A2']);
    expect(seats(filterAttendees(all, { status: 'not_checked_in' }))).toEqual(['A10', 'B1']);
    expect(filterAttendees(all, { status: 'checked_in', q: 'smith' })).toEqual([]);
  });
});

describe('summarizeAttendance', () => {
  it('always adds up, including for an empty screening', () => {
    expect(summarizeAttendance(all)).toEqual({ totalTickets: 3, checkedIn: 1, notCheckedIn: 2 });
    expect(summarizeAttendance([])).toEqual({ totalTickets: 0, checkedIn: 0, notCheckedIn: 0 });
  });
});
