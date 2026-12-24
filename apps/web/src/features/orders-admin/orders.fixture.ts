import { ApiError } from '@/api/client';
import type { CheckoutResponseDataItemsItem } from '@/api/generated/model';

// Shapes mirror #280 (GET /admin/orders and GET /admin/orders/{id}, docs/feature/cinema-operations.md)
// until backend endpoints merge to OpenAPI.

export const ADMIN_ORDER_STATUSES = [
  'pending',
  'pending_payment',
  'paid',
  'expired',
  'cancelled',
] as const;
export type AdminOrderStatus = (typeof ADMIN_ORDER_STATUSES)[number];

export const ORDER_TICKET_STATUSES = ['issued', 'checked_in', 'cancelled'] as const;
export type OrderTicketStatus = (typeof ORDER_TICKET_STATUSES)[number];

export const ORDER_TIMELINE_TYPES = [
  'created',
  'confirmed',
  'paid',
  'cancelled',
  'concessions_collected',
  'ticket_checked_in',
  'refund_requested',
  'refund_completed',
] as const;
export type KnownTimelineType = (typeof ORDER_TIMELINE_TYPES)[number];

export const REFUND_SOURCES = ['cancellation', 'late_payment'] as const;
export const REFUND_STATUSES = ['requested', 'completed', 'failed'] as const;

export type AdminOrderRow = {
  orderId: string;
  bookingCode: string;
  status: AdminOrderStatus;
  customerName: string;
  customerEmailMasked: string;
  isGuest: boolean;
  cinemaId: string;
  cinemaName: string;
  movieTitle: string;
  startAt: string;
  seatCount: number;
  concessionCount: number;
  totalAmount: number;
  createdAt: string;
  paidAt: string | null;
};

export type AdminOrderList = {
  data: AdminOrderRow[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

export type AdminOrderTicket = {
  ticketId: string;
  ticketCodeSuffix: string;
  seatLabel: string;
  status: OrderTicketStatus;
  checkedInAt: string | null;
  checkedInBy: string | null;
};

export type AdminOrderRefund = {
  refundId: string;
  source: string;
  status: string;
  amount: number;
};

export type AdminOrderTimelineEvent = {
  /** Server-defined event type; UI gracefully handles unknown future types. */
  type: string;
  at: string;
  by: string | null;
};

export type AdminOrderDetail = AdminOrderRow & {
  roomName: string;
  items: CheckoutResponseDataItemsItem[];
  tickets: AdminOrderTicket[];
  concessionsCollectedAt: string | null;
  concessionsCollectedBy: string | null;
  cancelledAt: string | null;
  refunds: AdminOrderRefund[];
  timeline: AdminOrderTimelineEvent[];
};

export type AdminOrdersQuery = {
  cinemaId?: string;
  status?: AdminOrderStatus;
  /** Booking dates (YYYY-MM-DD), inclusive. */
  from: string;
  to: string;
  q?: string;
  sort?: 'createdAt' | 'totalAmount';
  page: number;
  limit?: number;
};

export type FixtureCinema = { id: string; name: string };

export const FIXTURE_CINEMAS: readonly FixtureCinema[] = [
  { id: 'c0000000-0000-4000-8000-000000000001', name: 'CTS Nguyen Hue' },
  { id: 'c0000000-0000-4000-8000-000000000002', name: 'CTS Landmark' },
  { id: 'c0000000-0000-4000-8000-000000000003', name: 'CTS Thu Duc' },
];

const MOVIES = ['Stellar Odyssey', 'Midnight Circuit', 'Paper Lanterns', 'The Last Reel'];
const CUSTOMERS = ['An Nguyen', 'Binh Tran', 'Chi Le', 'Dung Pham', 'Hao Vo', 'Linh Do'];
const STAFF_NAMES = ['Le Thi Hoa', 'Mai Tran', 'Huy Dang'];
const SEAT_TYPES = ['STANDARD', 'VIP', 'COUPLE'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const TIME_ZONE = 'Asia/Ho_Chi_Minh';

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const vietnamDate = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function businessDateOf(iso: string): string {
  const parts = vietnamDate.formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function makeDetail(index: number, cinemas: readonly FixtureCinema[]): AdminOrderDetail {
  const rng = mulberry32(202612 + index * 97);
  const cinema = cinemas[index % cinemas.length];
  const createdMs = Date.now() - (index * 18 + rng() * 6) * 60 * 60 * 1000;
  const createdAt = new Date(createdMs).toISOString();

  // Deterministic special scenarios on early indices for tests and demo inspection:
  // index 0: paid, partially checked-in tickets, concessions collected
  // index 1: cancelled paid order with TWO refund requests and NO concessions
  // index 2: paid order with NO concessions and no tickets checked in yet
  const status: AdminOrderStatus =
    index === 0 || index === 2
      ? 'paid'
      : index === 1
        ? 'cancelled'
        : ADMIN_ORDER_STATUSES[index % ADMIN_ORDER_STATUSES.length];

  const isGuest = index % 4 === 0;
  const name = CUSTOMERS[index % CUSTOMERS.length];
  const seatCount = index === 0 ? 3 : index === 1 ? 2 : 1 + Math.floor(rng() * 3);
  const concessionLines =
    index === 1 || index === 2
      ? 0
      : index === 0
        ? 1
        : index % 4 === 0
          ? 0
          : 1 + Math.floor(rng() * 2);

  const items: CheckoutResponseDataItemsItem[] = [];
  for (let s = 0; s < seatCount; s += 1) {
    const seatType =
      s === 0 && index === 0 ? 'COUPLE' : SEAT_TYPES[Math.floor(rng() * SEAT_TYPES.length)];
    const unitAmount = seatType === 'COUPLE' ? 160000 : seatType === 'VIP' ? 120000 : 90000;
    items.push({
      kind: 'seat',
      seatId: `5e000000-0000-4000-8000-${String(index * 10 + s).padStart(12, '0')}`,
      label: `${String.fromCharCode(65 + Math.floor(s / 5))}${(s % 5) + 1}`,
      seatTypeCode: seatType,
      maxOccupancy: seatType === 'COUPLE' ? 2 : 1,
      quantity: 1,
      unitAmount,
      lineAmount: unitAmount,
    });
  }
  for (let c = 0; c < concessionLines; c += 1) {
    const quantity = 1 + Math.floor(rng() * 2);
    const unitAmount = c === 0 ? 45000 : 30000;
    items.push({
      kind: 'concession',
      concessionId: `cc000000-0000-4000-8000-${String(c + 1).padStart(12, '0')}`,
      label: c === 0 ? 'Popcorn Combo' : 'Cola',
      quantity,
      unitAmount,
      lineAmount: unitAmount * quantity,
    });
  }

  const totalAmount = items.reduce((sum, item) => sum + item.lineAmount, 0);
  const wasPaid = status === 'paid' || index === 1;
  const paidAt = wasPaid ? new Date(createdMs + 6 * 60 * 1000).toISOString() : null;
  const cancelledAt =
    status === 'cancelled' ? new Date(createdMs + 35 * 60 * 1000).toISOString() : null;

  const staffName = STAFF_NAMES[index % STAFF_NAMES.length];
  const startMs = createdMs + 2 * DAY_MS;
  const concessionsCollectedAt =
    status === 'paid' && concessionLines > 0 && (index === 0 || index % 5 === 0)
      ? new Date(startMs - 30 * 60 * 1000).toISOString()
      : null;
  const concessionsCollectedBy = concessionsCollectedAt ? staffName : null;

  const tickets: AdminOrderTicket[] =
    wasPaid || status === 'cancelled'
      ? items
          .filter((item) => item.kind === 'seat')
          .map((item, s) => {
            const suffix = Math.floor(rng() * 36 ** 4)
              .toString(36)
              .toUpperCase()
              .padStart(4, '0');
            if (status === 'cancelled') {
              return {
                ticketId: `70000000-0000-4000-8000-${String(index * 10 + s).padStart(12, '0')}`,
                ticketCodeSuffix: suffix,
                seatLabel: item.label ?? '',
                status: 'cancelled',
                checkedInAt: null,
                checkedInBy: null,
              };
            }
            const checkedIn = index === 0 ? s === 0 : index === 2 ? false : (index + s) % 2 === 1;
            return {
              ticketId: `70000000-0000-4000-8000-${String(index * 10 + s).padStart(12, '0')}`,
              ticketCodeSuffix: suffix,
              seatLabel: item.label ?? '',
              status: checkedIn ? 'checked_in' : 'issued',
              checkedInAt: checkedIn
                ? new Date(startMs - (20 - s * 3) * 60 * 1000).toISOString()
                : null,
              checkedInBy: checkedIn ? staffName : null,
            };
          })
      : [];

  const refunds: AdminOrderRefund[] =
    index === 1
      ? [
          {
            refundId: `6b000000-0000-4000-8000-${String(index * 10 + 1).padStart(12, '0')}`,
            source: 'cancellation',
            status: 'completed',
            amount: Math.round(totalAmount * 0.8),
          },
          {
            refundId: `6b000000-0000-4000-8000-${String(index * 10 + 2).padStart(12, '0')}`,
            source: 'late_payment',
            status: 'requested',
            amount: 50000,
          },
        ]
      : status === 'cancelled' && index % 2 === 0
        ? [
            {
              refundId: `6b000000-0000-4000-8000-${String(index * 10 + 1).padStart(12, '0')}`,
              source: 'cancellation',
              status: 'requested',
              amount: Math.round(totalAmount * 0.8),
            },
          ]
        : [];

  const timeline: AdminOrderTimelineEvent[] = [{ type: 'created', at: createdAt, by: null }];
  if (wasPaid || status === 'pending_payment' || status === 'expired') {
    timeline.push({
      type: 'confirmed',
      at: new Date(createdMs + 90 * 1000).toISOString(),
      by: null,
    });
  }
  if (paidAt) {
    timeline.push({ type: 'paid', at: paidAt, by: null });
  }
  if (cancelledAt) {
    timeline.push({ type: 'cancelled', at: cancelledAt, by: null });
  }
  if (concessionsCollectedAt) {
    timeline.push({
      type: 'concessions_collected',
      at: concessionsCollectedAt,
      by: concessionsCollectedBy,
    });
  }
  for (const t of tickets) {
    if (t.checkedInAt) {
      timeline.push({
        type: 'ticket_checked_in',
        at: t.checkedInAt,
        by: t.checkedInBy,
      });
    }
  }
  refunds.forEach((r, idx) => {
    timeline.push({
      type: 'refund_requested',
      at: new Date(createdMs + (40 + idx * 10) * 60 * 1000).toISOString(),
      by: null,
    });
    if (r.status === 'completed') {
      timeline.push({
        type: 'refund_completed',
        at: new Date(createdMs + (90 + idx * 10) * 60 * 1000).toISOString(),
        by: 'System',
      });
    }
  });
  timeline.sort((a, b) => (a.at < b.at ? -1 : 1));

  return {
    orderId: `0d000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    bookingCode: `BK${Math.floor(rng() * 36 ** 8)
      .toString(36)
      .toUpperCase()
      .padStart(8, '0')}`,
    status,
    customerName: name,
    customerEmailMasked: `${name.split(' ')[0].toLowerCase()}***@example.com`,
    isGuest,
    cinemaId: cinema.id,
    cinemaName: cinema.name,
    movieTitle: MOVIES[index % MOVIES.length],
    startAt: new Date(startMs).toISOString(),
    seatCount,
    concessionCount: concessionLines,
    totalAmount,
    createdAt,
    paidAt,
    roomName: `Room ${(index % 4) + 1}`,
    items,
    tickets,
    concessionsCollectedAt,
    concessionsCollectedBy,
    cancelledAt,
    refunds,
    timeline,
  };
}

const DEFAULT_DETAILS: AdminOrderDetail[] = Array.from({ length: 60 }, (_, i) =>
  makeDetail(i, FIXTURE_CINEMAS),
);

function resolveDetails(cinemas?: readonly FixtureCinema[]): AdminOrderDetail[] {
  if (!cinemas || cinemas.length === 0) return DEFAULT_DETAILS;
  return Array.from({ length: 60 }, (_, i) => makeDetail(i, cinemas));
}

/** Stable fixture IDs for detail-page tests and demos. */
export const KNOWN_ORDER_ID = DEFAULT_DETAILS[0].orderId;
export const DEMO_ORDER_IDS = {
  /** Paid, partially checked-in tickets, concessions collected. */
  partialCheckIn: DEFAULT_DETAILS[0].orderId,
  /** Cancelled paid order with two refund requests and no concessions. */
  twoRefundsNoConcessions: DEFAULT_DETAILS[1].orderId,
  /** Paid order with no concessions and no tickets checked in yet. */
  noConcessions: DEFAULT_DETAILS[2].orderId,
} as const;

export type AdminOrdersFixtureOptions = {
  cinemas?: readonly FixtureCinema[];
};

const delay = () => new Promise((resolve) => setTimeout(resolve, 60));

function notFound(): never {
  throw new ApiError(404, 'ORDER.NOT_FOUND', 'Order not found');
}

/** Server-style list: filter by booking date/status/cinema/q (bookingCode or customerName), sort, paginate. */
export async function listAdminOrders(
  query: AdminOrdersQuery,
  options?: AdminOrdersFixtureOptions,
): Promise<AdminOrderList> {
  await delay();
  const details = resolveDetails(options?.cinemas);
  const limit = query.limit ?? 20;
  const needle = query.q?.trim().toLowerCase();
  const filtered = details
    .filter((o) => {
      if (query.cinemaId && o.cinemaId !== query.cinemaId) return false;
      if (query.status && o.status !== query.status) return false;
      const day = businessDateOf(o.createdAt);
      if (day < query.from || day > query.to) return false;
      if (
        needle &&
        !o.bookingCode.toLowerCase().includes(needle) &&
        !o.customerName.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (query.sort === 'totalAmount') {
        return b.totalAmount - a.totalAmount;
      }
      return a.createdAt < b.createdAt ? 1 : -1;
    });

  const total = filtered.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const page = Math.min(query.page, Math.max(1, totalPages || 1));
  const start = (page - 1) * limit;
  return {
    data: filtered
      .slice(start, start + limit)
      .map(
        ({
          orderId,
          bookingCode,
          status,
          customerName,
          customerEmailMasked,
          isGuest,
          cinemaId,
          cinemaName,
          movieTitle,
          startAt,
          seatCount,
          concessionCount,
          totalAmount,
          createdAt,
          paidAt,
        }) => ({
          orderId,
          bookingCode,
          status,
          customerName,
          customerEmailMasked,
          isGuest,
          cinemaId,
          cinemaName,
          movieTitle,
          startAt,
          seatCount,
          concessionCount,
          totalAmount,
          createdAt,
          paidAt,
        }),
      ),
    meta: { page, limit, total, totalPages },
  };
}

/** 404 for unknown ids and for orders outside the caller's cinema — existence is not leaked. */
export async function getAdminOrderDetail(
  orderId: string,
  scopeCinemaId?: string,
  options?: AdminOrdersFixtureOptions,
): Promise<AdminOrderDetail> {
  await delay();
  const found = resolveDetails(options?.cinemas).find((o) => o.orderId === orderId);
  if (!found || (scopeCinemaId && found.cinemaId !== scopeCinemaId)) notFound();
  return found;
}
