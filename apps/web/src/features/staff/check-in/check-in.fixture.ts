// Provisional shapes until the ticket verify/check-in API lands in #214/#222.

export type TicketSummary = {
  ticketId: string;
  /** Last 4 of the ticket code — the full code is never returned or displayed. */
  ticketCodeSuffix: string;
  seatLabel: string;
  seatType: string;
  movieTitle: string;
  roomName: string;
  showtimeId: string;
  showtimeStartAt: string;
  guestName: string;
};

export type VerifyResult =
  | { status: 'valid'; ticket: TicketSummary }
  | { status: 'already_used'; ticket: TicketSummary; checkedInAt: string }
  | { status: 'cancelled'; ticket: TicketSummary }
  | { status: 'wrong_cinema' } // no ticket details leaked
  | { status: 'wrong_showtime'; ticket: TicketSummary }
  | { status: 'invalid' };

export type CheckInResult =
  | { status: 'checked_in'; checkedInAt: string }
  /** Server 409 mapped to a typed result — another device checked the ticket in first. */
  | { status: 'already_used'; checkedInAt: string };

type FixtureTicket = TicketSummary & {
  code: string;
  cinemaId: string;
  outcome: 'valid' | 'cancelled' | 'wrong_cinema';
};

const TODAY = new Date().toISOString().slice(0, 10);

/** Demo cinema ids the fixture recognizes; verify with any other cinemaId → wrong_cinema. */
export const DEMO_CINEMA_ID = 'cb7f4721-0303-482e-99ff-278113c6955c';
const OTHER_CINEMA_ID = '1ef6a4f2-42dc-4f4b-8779-e6140c4d6f5d';
const OTHER_SHOWTIME_ID = 'e5bb2dd9-7aa3-4baf-9b74-787c92946865';
const OWN_SHOWTIME_ID = '65733d61-0cba-48c7-8428-aa90d8e7b344';

function ticket(code: string, overrides: Partial<FixtureTicket> = {}): FixtureTicket {
  return {
    ticketId: `t-${code}`,
    ticketCodeSuffix: code.slice(-4),
    seatLabel: 'H7',
    seatType: 'STANDARD',
    movieTitle: 'Dune: Part Two',
    roomName: 'Acceptance Hall',
    showtimeId: OWN_SHOWTIME_ID,
    showtimeStartAt: `${TODAY}T20:00:00+07:00`,
    guestName: 'Demo Guest',
    code,
    cinemaId: DEMO_CINEMA_ID,
    outcome: 'valid',
    ...overrides,
  };
}

/**
 * Codes covering every verify outcome. `TIMEOUT` never resolves inside the
 * client timeout; `RACE` verifies valid but check-in returns already_used.
 */
export const DEMO_TICKET_CODES = {
  VALID: 'CTS-VALID-0001',
  VALID_TWO: 'CTS-VALID-0009',
  USED: 'CTS-USED-0002',
  CANCELLED: 'CTS-CXL-0003',
  WRONG_CINEMA: 'CTS-OTHER-0004',
  WRONG_SHOWTIME: 'CTS-WRONGSHOW-0005',
  TIMEOUT: 'CTS-TIMEOUT-0006',
  RACE: 'CTS-RACE-0007',
} as const;

const TICKETS: Record<string, FixtureTicket> = {
  [DEMO_TICKET_CODES.VALID]: ticket(DEMO_TICKET_CODES.VALID),
  [DEMO_TICKET_CODES.VALID_TWO]: ticket(DEMO_TICKET_CODES.VALID_TWO, { seatLabel: 'H8' }),
  [DEMO_TICKET_CODES.USED]: ticket(DEMO_TICKET_CODES.USED, { seatLabel: 'C3' }),
  [DEMO_TICKET_CODES.CANCELLED]: ticket(DEMO_TICKET_CODES.CANCELLED, {
    seatLabel: 'E5',
    outcome: 'cancelled',
  }),
  [DEMO_TICKET_CODES.WRONG_CINEMA]: ticket(DEMO_TICKET_CODES.WRONG_CINEMA, {
    cinemaId: OTHER_CINEMA_ID,
    outcome: 'wrong_cinema',
  }),
  [DEMO_TICKET_CODES.WRONG_SHOWTIME]: ticket(DEMO_TICKET_CODES.WRONG_SHOWTIME, {
    seatLabel: 'B1',
    showtimeId: OTHER_SHOWTIME_ID,
    showtimeStartAt: `${TODAY}T00:30:00+07:00`,
  }),
  [DEMO_TICKET_CODES.RACE]: ticket(DEMO_TICKET_CODES.RACE, { seatLabel: 'A1' }),
};

/** Codes that already passed the gate. */
const usedTickets = new Map<string, string>([[DEMO_TICKET_CODES.USED, `${TODAY}T18:45:00+07:00`]]);

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const LATENCY_MS = 300;
/** Long enough that the client timeout always fires first. */
const HANG_MS = 60_000;

const norm = (code: string) => code.replace(/[^A-Z0-9]/g, '');

export async function fixtureVerify(input: {
  code: string;
  cinemaId: string;
  showtimeId?: string;
}): Promise<VerifyResult> {
  // Input arrives normalized (uppercase, no dashes); keys are normalized the same way.
  const key = norm(input.code);
  if (key === norm(DEMO_TICKET_CODES.TIMEOUT)) {
    await delay(HANG_MS);
    return { status: 'invalid' };
  }
  await delay(LATENCY_MS);

  const found = Object.values(TICKETS).find((t) => norm(t.code) === key);
  if (!found) return { status: 'invalid' };
  if (found.cinemaId !== input.cinemaId) return { status: 'wrong_cinema' };
  const usedAt = usedTickets.get(found.code);
  if (usedAt) return { status: 'already_used', ticket: strip(found), checkedInAt: usedAt };
  if (found.outcome === 'cancelled') return { status: 'cancelled', ticket: strip(found) };
  if (input.showtimeId && input.showtimeId !== found.showtimeId) {
    return { status: 'wrong_showtime', ticket: strip(found) };
  }
  return { status: 'valid', ticket: strip(found) };
}

export async function fixtureCheckIn(input: { ticketId: string }): Promise<CheckInResult> {
  await delay(LATENCY_MS);
  const code = input.ticketId.replace(/^t-/, '');
  const found = TICKETS[code];
  const usedAt = usedTickets.get(code);
  if (usedAt || input.ticketId === `t-${DEMO_TICKET_CODES.RACE}`) {
    return { status: 'already_used', checkedInAt: usedAt ?? `${TODAY}T19:02:00+07:00` };
  }
  if (!found || found.outcome !== 'valid')
    return { status: 'already_used', checkedInAt: `${TODAY}T19:00:00+07:00` };
  const checkedInAt = new Date().toISOString();
  usedTickets.set(code, checkedInAt);
  return { status: 'checked_in', checkedInAt };
}

const strip = (t: FixtureTicket): TicketSummary => {
  const { code: _code, cinemaId: _cinemaId, outcome: _outcome, ...summary } = t;
  return summary;
};

/** Test helper: reset the in-memory used state. */
export function resetCheckInFixture() {
  usedTickets.clear();
  usedTickets.set(DEMO_TICKET_CODES.USED, `${TODAY}T18:45:00+07:00`);
}
