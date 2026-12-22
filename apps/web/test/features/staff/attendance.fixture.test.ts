import { describe, expect, it } from 'vitest';
import {
  ATTENDANCE_PAGE_SIZE,
  attendanceTickets,
  EMPTY_SHOWTIME_PREFIX,
  fetchShowtimeAttendance,
} from '@/features/staff/attendance/attendance.fixture';

const ID = 'staff-fixture-a';
const OTHER_ID = 'staff-fixture-b';

describe('attendance fixture', () => {
  it('is deterministic per showtime id', async () => {
    const a = await fetchShowtimeAttendance(ID);
    const b = await fetchShowtimeAttendance(ID);
    expect(a).toEqual(b);
  });

  it('produces different tickets for different showtime ids', () => {
    expect(attendanceTickets(ID).map((t) => t.ticketId)).not.toEqual(
      attendanceTickets(OTHER_ID).map((t) => t.ticketId),
    );
  });

  it('always returns more than one page and includes all statuses', async () => {
    const res = await fetchShowtimeAttendance(ID);
    expect(res.meta.total).toBeGreaterThan(ATTENDANCE_PAGE_SIZE);
    expect(res.summary.totalTickets).toBe(res.meta.total);
    expect(res.summary.checkedIn).toBeGreaterThan(0);
    expect(res.summary.notCheckedIn).toBeGreaterThan(0);
    expect(res.summary.cancelled).toBeGreaterThan(0);
    const page2 = await fetchShowtimeAttendance(ID, { page: 2 });
    expect(page2.data.length).toBeGreaterThan(0);
  });

  it('marks a couple seat with a shared pair label', () => {
    const tickets = attendanceTickets(ID);
    const pair = tickets.filter((t) => t.pairLabel === 'H7+H8');
    expect(pair).toHaveLength(2);
    expect(pair[0].seatType).toBe('COUPLE');
    expect(pair[1].seatType).toBe('COUPLE');
  });

  it('returns an empty list for the empty showtime', async () => {
    const res = await fetchShowtimeAttendance(`${EMPTY_SHOWTIME_PREFIX}-empty`);
    expect(res.meta.total).toBe(0);
    expect(res.summary.totalTickets).toBe(0);
    expect(res.data).toEqual([]);
  });

  it('filters by status', async () => {
    const res = await fetchShowtimeAttendance(ID, { status: 'checked_in' });
    expect(res.data.length).toBeGreaterThan(0);
    expect(res.data.every((t) => t.status === 'checked_in')).toBe(true);
    expect(res.meta.total).toBeLessThan(res.summary.totalTickets);
    // Summary stays whole-showtime regardless of the filter.
    expect(res.summary.totalTickets).toBe(attendanceTickets(ID).length);
  });

  it('searches by seat label or guest name', async () => {
    const ticket = attendanceTickets(ID)[5];
    const bySeat = await fetchShowtimeAttendance(ID, { q: ticket.seatLabel });
    expect(bySeat.data.map((t) => t.seatLabel)).toContain(ticket.seatLabel);
    const byName = await fetchShowtimeAttendance(ID, { q: ticket.customerName });
    expect(byName.data.every((t) => t.customerName === ticket.customerName)).toBe(true);
    const none = await fetchShowtimeAttendance(ID, { q: 'no-such-seat-zzz' });
    expect(none.meta.total).toBe(0);
  });

  it('only stores the booking code suffix', () => {
    for (const t of attendanceTickets(ID)) {
      expect(t.bookingCodeSuffix).toMatch(/^\d{4}$/);
    }
  });
});
