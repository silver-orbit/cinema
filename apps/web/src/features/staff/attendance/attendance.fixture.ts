// Fixture mirrors GET /admin/showtimes/{id}/attendance (#277, docs/feature/cinema-operations.md)
// until #277 merges and Orval generates the live hook.

export const ATTENDANCE_STATUSES = ['checked_in', 'not_checked_in'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];

export type AttendanceItem = {
  ticketId: string;
  seatLabel: string;
  seatTypeCode: string;
  customerName: string;
  bookingCodeSuffix: string;
  status: AttendanceStatus;
  checkedInAt: string | null;
};

export type AttendanceSummary = {
  totalTickets: number;
  checkedIn: number;
  notCheckedIn: number;
};

export type AttendanceMeta = {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
};

export type AttendanceResponse = {
  data: AttendanceItem[];
  summary: AttendanceSummary;
  meta: AttendanceMeta;
};

export type AttendanceQuery = {
  status?: AttendanceStatus;
  q?: string;
  page?: number;
  limit?: number;
};

export const ATTENDANCE_PAGE_SIZE = 20;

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

const SUFFIX_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROWS = 'ABCDEFGH';
const LATENCY_MS = 80;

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

function makeSuffix(rand: () => number): string {
  let out = '';
  for (let i = 0; i < 4; i += 1) {
    out += SUFFIX_CHARS[Math.floor(rand() * SUFFIX_CHARS.length)];
  }
  return out;
}

function buildTickets(showtimeId: string): AttendanceItem[] {
  if (showtimeId.startsWith(EMPTY_SHOWTIME_PREFIX)) return [];
  const rand = rng(hashId(showtimeId));
  // 28–39 active tickets so pagination (> 20 per page) is always exercised.
  const count = 28 + Math.floor(rand() * 12);
  const tickets: AttendanceItem[] = [];

  for (let i = 0; i < count; i += 1) {
    const row = ROWS[Math.floor(i / 8) % ROWS.length];
    const seat = (i % 8) + 1;
    const status: AttendanceStatus = rand() < 0.48 ? 'checked_in' : 'not_checked_in';
    const seatTypeCode = i === 0 ? 'COUPLE' : i % 5 === 0 ? 'VIP' : 'STANDARD';
    tickets.push({
      ticketId: `${showtimeId}-t${String(i + 1).padStart(3, '0')}`,
      seatLabel: `${row}${seat}`,
      seatTypeCode,
      customerName: NAMES[i % NAMES.length],
      bookingCodeSuffix: makeSuffix(rand),
      status,
      checkedInAt:
        status === 'checked_in'
          ? new Date(Date.UTC(2026, 0, 5, 11 + (i % 6), (i * 7) % 60)).toISOString()
          : null,
    });
  }

  // Guarantee both statuses exist for filter tests.
  tickets[0].status = 'checked_in';
  tickets[0].checkedInAt = new Date(Date.UTC(2026, 0, 5, 12, 15)).toISOString();
  tickets[1].status = 'not_checked_in';
  tickets[1].checkedInAt = null;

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

/** Simulates GET /admin/showtimes/{id}/attendance with filtering, paging, and whole-showtime summary. */
export async function fetchShowtimeAttendance(
  showtimeId: string,
  query: AttendanceQuery = {},
  signal?: AbortSignal,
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

  const limit = Math.min(100, Math.max(1, query.limit ?? ATTENDANCE_PAGE_SIZE));
  const page = Math.max(1, query.page ?? 1);
  const total = filtered.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const data = filtered.slice((page - 1) * limit, page * limit);
  const summary: AttendanceSummary = {
    totalTickets: all.length,
    checkedIn: all.filter((t) => t.status === 'checked_in').length,
    notCheckedIn: all.filter((t) => t.status === 'not_checked_in').length,
  };

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, LATENCY_MS);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });

  return {
    data,
    summary,
    meta: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}
