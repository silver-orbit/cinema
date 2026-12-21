// Provisional shapes until the counter lookup/collection API lands in #214.

export type CounterOrder = {
  orderId: string;
  bookingCode: string;
  status: 'pending' | 'pending_payment' | 'paid' | 'expired' | 'cancelled';
  cinemaId: string;
  cinemaName: string;
  movieTitle: string;
  roomName: string;
  showtimeStartAt: string;
  customerName: string; // no email/phone
  seats: { label: string; seatTypeCode: string }[];
  concessions: { label: string; quantity: number }[];
  ticketsCollectedAt: string | null;
  /** Staff display name assigned by the server, never the client. */
  ticketsCollectedBy: string | null;
  concessionsCollectedAt: string | null;
  concessionsCollectedBy: string | null;
};

const TODAY = new Date().toISOString().slice(0, 10);
export const DEMO_CINEMA_ID = 'cb7f4721-0303-482e-99ff-278113c6955c';
const OTHER_CINEMA_ID = '1ef6a4f2-42dc-4f4b-8779-e6140c4d6f5d';

/** Demo booking codes covering every counter state. */
export const DEMO_BOOKING_CODES = {
  /** Paid, tickets + concessions, nothing collected. */
  FULL: 'BKG-FULL-001',
  /** Paid, seats only (no concessions). */
  SEATS: 'BKG-SEATS-002',
  /** Paid, tickets already collected, concessions pending. */
  PARTIAL: 'BKG-PART-003',
  /** Fully collected. */
  DONE: 'BKG-DONE-004',
  /** Awaiting payment — not collectible. */
  PENDING: 'BKG-PEND-005',
  CANCELLED: 'BKG-CXL-006',
  /** Belongs to another cinema — same 404 as an unknown code. */
  OTHER: 'BKG-OTHER-007',
  /** Collect calls on this order never resolve inside the client timeout. */
  TIMEOUT: 'BKG-SLOW-008',
  /** Verify passes but collect 409s — "another staff" collected first. */
  RACE: 'BKG-RACE-009',
} as const;

function order(code: string, overrides: Partial<CounterOrder> = {}): CounterOrder {
  return {
    orderId: `o-${code}`,
    bookingCode: code,
    status: 'paid',
    cinemaId: DEMO_CINEMA_ID,
    cinemaName: 'Rạp Demo',
    movieTitle: 'Dune: Part Two',
    roomName: 'Acceptance Hall',
    showtimeStartAt: `${TODAY}T20:00:00+07:00`,
    customerName: 'Demo Guest',
    seats: [
      { label: 'H7', seatTypeCode: 'STANDARD' },
      { label: 'H8', seatTypeCode: 'STANDARD' },
    ],
    concessions: [
      { label: 'Popcorn (L)', quantity: 1 },
      { label: 'Cola', quantity: 2 },
    ],
    ticketsCollectedAt: null,
    ticketsCollectedBy: null,
    concessionsCollectedAt: null,
    concessionsCollectedBy: null,
    ...overrides,
  };
}

function initialOrders(): Record<string, CounterOrder> {
  return {
    [DEMO_BOOKING_CODES.FULL]: order(DEMO_BOOKING_CODES.FULL),
    [DEMO_BOOKING_CODES.SEATS]: order(DEMO_BOOKING_CODES.SEATS, { concessions: [] }),
    [DEMO_BOOKING_CODES.PARTIAL]: order(DEMO_BOOKING_CODES.PARTIAL, {
      ticketsCollectedAt: `${TODAY}T19:10:00+07:00`,
      ticketsCollectedBy: 'Lan Nguyen',
    }),
    [DEMO_BOOKING_CODES.DONE]: order(DEMO_BOOKING_CODES.DONE, {
      ticketsCollectedAt: `${TODAY}T18:40:00+07:00`,
      ticketsCollectedBy: 'Lan Nguyen',
      concessionsCollectedAt: `${TODAY}T18:41:00+07:00`,
      concessionsCollectedBy: 'Lan Nguyen',
    }),
    [DEMO_BOOKING_CODES.PENDING]: order(DEMO_BOOKING_CODES.PENDING, {
      status: 'pending_payment',
    }),
    [DEMO_BOOKING_CODES.CANCELLED]: order(DEMO_BOOKING_CODES.CANCELLED, { status: 'cancelled' }),
    [DEMO_BOOKING_CODES.OTHER]: order(DEMO_BOOKING_CODES.OTHER, {
      cinemaId: OTHER_CINEMA_ID,
      cinemaName: 'CTS Riverside',
    }),
    [DEMO_BOOKING_CODES.TIMEOUT]: order(DEMO_BOOKING_CODES.TIMEOUT),
    [DEMO_BOOKING_CODES.RACE]: order(DEMO_BOOKING_CODES.RACE),
  };
}

let orders = initialOrders();

export function resetCounterFixture() {
  orders = initialOrders();
}

const LATENCY_MS = 300;
/** Long enough that the client timeout always fires first. */
const HANG_MS = 60_000;
const OTHER_STAFF = 'Mai Tran';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const norm = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
const clone = (o: CounterOrder): CounterOrder => ({
  ...o,
  seats: o.seats.map((s) => ({ ...s })),
  concessions: o.concessions.map((c) => ({ ...c })),
});

function findOrder(code: string, cinemaId: string): CounterOrder | null {
  const found = Object.values(orders).find(
    (o) => norm(o.bookingCode) === norm(code) && o.cinemaId === cinemaId,
  );
  return found ? clone(found) : null;
}

export async function fixtureLookup(input: {
  bookingCode: string;
  cinemaId: string;
}): Promise<CounterOrder | null> {
  await delay(LATENCY_MS);
  return findOrder(input.bookingCode, input.cinemaId);
}

/** Flips the RACE order to collected-by-other-staff, so the next read shows it. */
function maybeRace(orderId: string, kind: 'tickets' | 'concessions'): boolean {
  const o = orders[DEMO_BOOKING_CODES.RACE];
  if (!o || o.orderId !== orderId) return false;
  const now = new Date().toISOString();
  if (kind === 'tickets') {
    o.ticketsCollectedAt ??= now;
    o.ticketsCollectedBy ??= OTHER_STAFF;
  } else {
    o.concessionsCollectedAt ??= now;
    o.concessionsCollectedBy ??= OTHER_STAFF;
  }
  return true;
}

export async function fixtureCollectTickets(input: {
  orderId: string;
  cinemaId: string;
}): Promise<CounterOrder> {
  const o = Object.values(orders).find((x) => x.orderId === input.orderId);
  if (o?.bookingCode === DEMO_BOOKING_CODES.TIMEOUT) {
    await delay(HANG_MS);
    return clone(o);
  }
  await delay(LATENCY_MS);
  if (!o || o.cinemaId !== input.cinemaId) throw new FixtureNotFound();
  if (o.status !== 'paid') throw new FixtureNotPaid();
  if (maybeRace(o.orderId, 'tickets') || o.ticketsCollectedAt) throw new FixtureAlreadyCollected();
  o.ticketsCollectedAt = new Date().toISOString();
  o.ticketsCollectedBy = 'Demo Staff';
  return clone(o);
}

export async function fixtureCollectConcessions(input: {
  orderId: string;
  cinemaId: string;
}): Promise<CounterOrder> {
  const o = Object.values(orders).find((x) => x.orderId === input.orderId);
  if (o?.bookingCode === DEMO_BOOKING_CODES.TIMEOUT) {
    await delay(HANG_MS);
    return clone(o);
  }
  await delay(LATENCY_MS);
  if (!o || o.cinemaId !== input.cinemaId) throw new FixtureNotFound();
  if (o.status !== 'paid') throw new FixtureNotPaid();
  if (o.concessions.length === 0) throw new FixtureNoConcessions();
  if (maybeRace(o.orderId, 'concessions') || o.concessionsCollectedAt)
    throw new FixtureAlreadyCollected();
  o.concessionsCollectedAt = new Date().toISOString();
  o.concessionsCollectedBy = 'Demo Staff';
  return clone(o);
}

/** Internal markers; the api layer maps them onto ApiError codes. */
export class FixtureNotFound extends Error {}
export class FixtureNotPaid extends Error {}
export class FixtureAlreadyCollected extends Error {}
export class FixtureNoConcessions extends Error {}
