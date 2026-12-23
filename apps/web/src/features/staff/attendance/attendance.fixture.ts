// Fixture data shape is provisional until the attendance API lands in #214.

export type AttendanceStatus = 'not_checked_in' | 'checked_in' | 'cancelled';

export type AttendanceItem = {
  ticketId: string;
  seatLabel: string;
  seatType: string;
  pairLabel: string | null;
  customerName: string;
  bookingCodeSuffix: string;
  status: AttendanceStatus;
  checkedInAt: string | null;
};

export type AttendanceResponse = {
  summary: {
    totalTickets: number;
    checkedIn: number;
    notCheckedIn: number;
    cancelled: number;
  };
  data: AttendanceItem[];
  meta: { page: number; pageSize: number; total: number };
};

export type AttendanceQuery = {
  status?: 'checked_in' | 'not_checked_in';
  q?: string;
  page?: number;
};

export const ATTENDANCE_PAGE_SIZE = 10;

/** Any showtime whose id starts with this prefix returns an empty list. */
export const EMPTY_SHOWTIME_PREFIX = '00000000';

const NAMES = [
  'An Nguyen',
  'Binh Tran',
  'Chi Le',
  'Dung Pham',
  'Em Ha',
  'Giang Vo',
  'Hanh Do',
  'Khoa Bui',
  'Linh Hoang',
  'Minh Dang',
  'Nga Truong',
  'Phuc Ngo',
  'Quyen Duong',
  'Son Ly',
  'Thao Mai',
  'Uyen Chu',
];

const ROWS = 'ABCDEFGH';
const LATENCY_MS = 120;

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 — deterministic per showtimeId so tests and reloads agree. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildTickets(showtimeId: string): AttendanceItem[] {
  if (showtimeId.startsWith(EMPTY_SHOWTIME_PREFIX)) return [];
  const rand = rng(hashId(showtimeId));
  const count = 24 + Math.floor(rand() * 12); // 24–35 tickets, always >1 page
  const tickets: AttendanceItem[] = [];

  for (let i = 0; i < count; i += 1) {
    const row = ROWS[Math.floor(i / 8) % ROWS.length];
    const seat = (i % 8) + 1;
    const roll = rand();
    const status: AttendanceStatus =
      roll < 0.5 ? 'checked_in' : roll < 0.92 ? 'not_checked_in' : 'cancelled';
    tickets.push({
      ticketId: `${showtimeId}-t${String(i + 1).padStart(3, '0')}`,
      seatLabel: `${row}${seat}`,
      seatType: i % 5 === 0 ? 'VIP' : 'STANDARD',
      pairLabel: null,
      customerName: NAMES[i % NAMES.length],
      bookingCodeSuffix: String(1000 + Math.floor(rand() * 9000)),
      status,
      checkedInAt:
        status === 'checked_in'
          ? new Date(Date.UTC(2026, 0, 5, 11 + (i % 6), (i * 7) % 60)).toISOString()
          : null,
    });
  }

  // Always include a couple seat: two tickets sharing a pair label.
  tickets[0].pairLabel = 'H7+H8';
  tickets[0].seatLabel = 'H7';
  tickets[0].seatType = 'COUPLE';
  tickets[1].pairLabel = 'H7+H8';
  tickets[1].seatLabel = 'H8';
  tickets[1].seatType = 'COUPLE';
  tickets[1].customerName = tickets[0].customerName;
  tickets[1].bookingCodeSuffix = tickets[0].bookingCodeSuffix;

  // Guarantee at least one cancelled ticket.
  tickets[2].status = 'cancelled';
  tickets[2].checkedInAt = null;

  return tickets;
}

const ticketCache = new Map<string, AttendanceItem[]>();

export function attendanceTickets(showtimeId: string): AttendanceItem[] {
  let tickets = ticketCache.get(showtimeId);
  if (!tickets) {
    tickets = buildTickets(showtimeId);
    ticketCache.set(showtimeId, tickets);
  }
  return tickets;
}

/** Simulates a server-side filtered/paginated attendance endpoint. */
export async function fetchShowtimeAttendance(
  showtimeId: string,
  query: AttendanceQuery = {},
): Promise<AttendanceResponse> {
  const all = attendanceTickets(showtimeId);

  let filtered = all;
  if (query.status) filtered = filtered.filter((t) => t.status === query.status);
  const q = query.q?.trim().toLowerCase();
  if (q) {
    filtered = filtered.filter(
      (t) => t.seatLabel.toLowerCase().includes(q) || t.customerName.toLowerCase().includes(q),
    );
  }

  const page = Math.max(1, query.page ?? 1);
  const data = filtered.slice((page - 1) * ATTENDANCE_PAGE_SIZE, page * ATTENDANCE_PAGE_SIZE);
  const summary = {
    totalTickets: all.length,
    checkedIn: all.filter((t) => t.status === 'checked_in').length,
    notCheckedIn: all.filter((t) => t.status === 'not_checked_in').length,
    cancelled: all.filter((t) => t.status === 'cancelled').length,
  };

  await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
  return { summary, data, meta: { page, pageSize: ATTENDANCE_PAGE_SIZE, total: filtered.length } };
}
