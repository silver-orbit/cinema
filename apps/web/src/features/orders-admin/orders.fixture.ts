import { ApiError } from '@/api/client';
import type { CheckoutResponseDataItemsItem } from '@/api/generated/model';

// Provisional shapes until #214 publishes the admin orders API contract.
export type AdminOrderStatus = 'pending' | 'pending_payment' | 'paid' | 'expired' | 'cancelled';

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
  showtimeStartAt: string;
  seatCount: number;
  concessionCount: number;
  totalAmount: number;
  createdAt: string;
  paidAt: string | null;
};

export type AdminOrderList = {
  data: AdminOrderRow[];
  meta: { page: number; pageSize: number; total: number };
};

/** Who handed over a group at the counter — staff display name from the server. */
export type OrderCollectionEntry = { collectedAt: string; collectedBy: string } | null;

export type OrderTicket = {
  ticketCodeSuffix: string;
  seatLabel: string;
  seatType: string;
  /** Counter hand-over — independent of QR check-in. */
  handedOverAt: string | null;
  checkedInAt: string | null;
};

export type OrderActivity = {
  at: string;
  type:
    | 'created'
    | 'payment_started'
    | 'paid'
    | 'expired'
    | 'cancelled'
    | 'tickets_collected'
    | 'concessions_collected'
    | 'ticket_checked_in';
  /** 'Customer' | 'System' | staff display name */
  actor: string;
  summary: string;
};

export type AdminOrderDetail = AdminOrderRow & {
  roomName: string;
  items: CheckoutResponseDataItemsItem[];
  payment: {
    status: 'none' | 'pending' | 'succeeded' | 'failed';
    provider: 'PAYOS' | 'MOCK' | null;
    paidAt: string | null;
  };
  collection: {
    tickets: OrderCollectionEntry;
    concessions: OrderCollectionEntry;
  };
  tickets: OrderTicket[];
  /** Ascending by time, derived from the same fixture data. */
  activity: OrderActivity[];
  cancelledAt: string | null;
};

export type AdminOrdersQuery = {
  cinemaId?: string;
  status?: AdminOrderStatus;
  /** Business dates (YYYY-MM-DD), inclusive. */
  from: string;
  to: string;
  q?: string;
  page: number;
  pageSize?: number;
};

export type FixtureCinema = { id: string; name: string };

export const FIXTURE_CINEMAS: readonly FixtureCinema[] = [
  { id: 'c0000000-0000-4000-8000-000000000001', name: 'CTS Nguyen Hue' },
  { id: 'c0000000-0000-4000-8000-000000000002', name: 'CTS Landmark' },
  { id: 'c0000000-0000-4000-8000-000000000003', name: 'CTS Thu Duc' },
];

const MOVIES = ['Stellar Odyssey', 'Midnight Circuit', 'Paper Lanterns', 'The Last Reel'];
const CUSTOMERS = ['An Nguyen', 'Binh Tran', 'Chi Le', 'Dung Pham', 'Hao Vo', 'Linh Do'];
const COUNTER_STAFF = ['Mai Tran', 'Huy Dang', 'Lan Vo'];
const STATUSES: AdminOrderStatus[] = ['pending', 'pending_payment', 'paid', 'expired', 'cancelled'];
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
  const createdMs = Date.now() - (index * 26 + rng() * 8) * 60 * 60 * 1000;
  const createdAt = new Date(createdMs).toISOString();
  const status = STATUSES[index % STATUSES.length];
  const isGuest = index % 5 === 0;
  const name = CUSTOMERS[index % CUSTOMERS.length];
  const seatCount = 1 + Math.floor(rng() * 4);
  const concessionLines = index % 4 === 0 ? 0 : 1 + Math.floor(rng() * 2);

  const items: CheckoutResponseDataItemsItem[] = [];
  for (let s = 0; s < seatCount; s += 1) {
    const seatType = SEAT_TYPES[Math.floor(rng() * SEAT_TYPES.length)];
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

  const paid = status === 'paid';
  const paidAt = paid ? new Date(createdMs + 8 * 60 * 1000).toISOString() : null;
  const cancelledAt =
    status === 'cancelled' ? new Date(createdMs + 30 * 60 * 1000).toISOString() : null;

  // Collection only happens on paid orders, always after paidAt.
  const collector = COUNTER_STAFF[index % COUNTER_STAFF.length];
  const ticketsAt = createdMs + 2 * DAY_MS;
  const ticketsCollected = paid && index % 3 === 0;
  const concessionsCollected = paid && concessionLines > 0 && index % 6 === 0;
  const collection: AdminOrderDetail['collection'] = {
    tickets: ticketsCollected
      ? { collectedAt: new Date(ticketsAt).toISOString(), collectedBy: collector }
      : null,
    concessions: concessionsCollected
      ? { collectedAt: new Date(ticketsAt + 15 * 60 * 1000).toISOString(), collectedBy: collector }
      : null,
  };

  const tickets: AdminOrderDetail['tickets'] = items
    .filter((item) => item.kind === 'seat')
    .map((item, s) => ({
      ticketCodeSuffix: Math.floor(rng() * 36 ** 4)
        .toString(36)
        .toUpperCase()
        .padStart(4, '0'),
      seatLabel: item.label ?? '',
      seatType: item.seatTypeCode ?? 'STANDARD',
      handedOverAt: ticketsCollected ? new Date(ticketsAt).toISOString() : null,
      // check-in is independent of hand-over: either can exist without the other
      checkedInAt:
        paid && (index + s) % 2 === 1
          ? new Date(ticketsAt + (s + 1) * 25 * 60 * 1000).toISOString()
          : null,
    }));

  const activity: AdminOrderDetail['activity'] = [
    {
      at: createdAt,
      type: 'created',
      actor: isGuest ? 'Guest' : 'Customer',
      summary: `Order placed for ${seatCount} ticket${seatCount > 1 ? 's' : ''}`,
    },
  ];
  if (paid || status === 'pending_payment' || status === 'expired') {
    activity.push({
      at: new Date(createdMs + 60 * 1000).toISOString(),
      type: 'payment_started',
      actor: 'Customer',
      summary: 'Payment attempt started (PAYOS)',
    });
  }
  if (paidAt) {
    activity.push({ at: paidAt, type: 'paid', actor: 'System', summary: 'Payment confirmed' });
  }
  if (status === 'expired') {
    activity.push({
      at: new Date(createdMs + 30 * 60 * 1000).toISOString(),
      type: 'expired',
      actor: 'System',
      summary: 'Payment window expired — order expired',
    });
  }
  if (cancelledAt) {
    activity.push({
      at: cancelledAt,
      type: 'cancelled',
      actor: 'Customer',
      summary: 'Order cancelled',
    });
  }
  if (collection.tickets) {
    activity.push({
      at: collection.tickets.collectedAt,
      type: 'tickets_collected',
      actor: collection.tickets.collectedBy,
      summary: `${tickets.length} ticket${tickets.length > 1 ? 's' : ''} handed over at the counter`,
    });
  }
  if (collection.concessions) {
    activity.push({
      at: collection.concessions.collectedAt,
      type: 'concessions_collected',
      actor: collection.concessions.collectedBy,
      summary: `${concessionLines} concession item${concessionLines > 1 ? 's' : ''} handed over`,
    });
  }
  tickets.forEach((t) => {
    if (t.checkedInAt) {
      activity.push({
        at: t.checkedInAt,
        type: 'ticket_checked_in',
        actor: 'System',
        summary: `Ticket …${t.ticketCodeSuffix} checked in`,
      });
    }
  });
  activity.sort((a, b) => (a.at < b.at ? -1 : 1));

  return {
    orderId: `0d000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    bookingCode: `BK${Math.floor(rng() * 36 ** 6)
      .toString(36)
      .toUpperCase()
      .padStart(6, '0')}`,
    status,
    customerName: name,
    customerEmailMasked: `${name.split(' ')[0].toLowerCase()}***@example.com`,
    isGuest,
    cinemaId: cinema.id,
    cinemaName: cinema.name,
    movieTitle: MOVIES[index % MOVIES.length],
    showtimeStartAt: new Date(createdMs + 2 * DAY_MS).toISOString(),
    seatCount,
    concessionCount: concessionLines,
    totalAmount: items.reduce((sum, item) => sum + item.lineAmount, 0),
    createdAt,
    paidAt,
    roomName: `Room ${(index % 4) + 1}`,
    items,
    payment: paid
      ? {
          status: 'succeeded',
          provider: 'PAYOS',
          paidAt,
        }
      : status === 'pending_payment'
        ? { status: 'pending', provider: 'PAYOS', paidAt: null }
        : status === 'expired'
          ? { status: 'failed', provider: 'PAYOS', paidAt: null }
          : { status: 'none', provider: null, paidAt: null },
    collection,
    tickets,
    activity,
    cancelledAt,
  };
}

// 60 orders: every status, guests + customers, some without concessions, ~6 pages.
const DEFAULT_DETAILS: AdminOrderDetail[] = Array.from({ length: 60 }, (_, i) =>
  makeDetail(i, FIXTURE_CINEMAS),
);

function resolveDetails(cinemas?: readonly FixtureCinema[]): AdminOrderDetail[] {
  if (!cinemas || cinemas.length === 0) return DEFAULT_DETAILS;
  return Array.from({ length: 60 }, (_, i) => makeDetail(i, cinemas));
}

/** First fixture order — stable id for detail-page tests. */
export const KNOWN_ORDER_ID = DEFAULT_DETAILS[0].orderId;

/** Demo orders for collection states — paid orders picked deterministically. */
export const DEMO_ORDER_IDS = {
  /** Paid, nothing collected yet. */
  notCollected: DEFAULT_DETAILS[2].orderId,
  /** Tickets handed over, concessions still pending. */
  partial: DEFAULT_DETAILS[57].orderId,
  /** Tickets + concessions both handed over. */
  full: DEFAULT_DETAILS[42].orderId,
  /** Paid order with no concession items. */
  noConcessions: DEFAULT_DETAILS[12].orderId,
} as const;

export type AdminOrdersFixtureOptions = {
  cinemas?: readonly FixtureCinema[];
};

const delay = () => new Promise((resolve) => setTimeout(resolve, 120));

function notFound(): never {
  throw new ApiError(404, 'ORDER.NOT_FOUND', 'Order not found');
}

/** Server-style list: filter, sort newest first, paginate — with simulated latency. */
export async function listAdminOrders(
  query: AdminOrdersQuery,
  options?: AdminOrdersFixtureOptions,
): Promise<AdminOrderList> {
  await delay();
  const details = resolveDetails(options?.cinemas);
  const pageSize = query.pageSize ?? 10;
  const needle = query.q?.trim().toUpperCase();
  const filtered = details
    .filter((o) => {
      if (query.cinemaId && o.cinemaId !== query.cinemaId) return false;
      if (query.status && o.status !== query.status) return false;
      const day = businessDateOf(o.createdAt);
      if (day < query.from || day > query.to) return false;
      if (needle && !o.bookingCode.toUpperCase().includes(needle)) return false;
      return true;
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  const total = filtered.length;
  const page = Math.min(query.page, Math.max(1, Math.ceil(total / pageSize) || 1));
  const start = (page - 1) * pageSize;
  return {
    data: filtered
      .slice(start, start + pageSize)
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
          showtimeStartAt,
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
          showtimeStartAt,
          seatCount,
          concessionCount,
          totalAmount,
          createdAt,
          paidAt,
        }),
      ),
    meta: { page, pageSize, total },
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
