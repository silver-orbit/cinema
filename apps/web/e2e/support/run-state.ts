import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface TrackedOrder {
  orderId: string;
  version: number;
  expiresAt: string;
  /** HttpOnly guest_session cookie, captured so teardown can cancel the order. */
  cookieName: string;
  cookieValue: string;
}

export interface RunState {
  runId: string;
  /** Admin access token reused by teardown; file is gitignored and deleted after teardown. */
  adminToken?: string;
  showtimeId: string;
  showtimeStatus: string;
  showDate: string;
  startAt: string;
  startTimeLabel: string;
  /** Second published showtime (later same day) used by the sales-close-cap test. */
  capShowtimeId?: string;
  capShowtimeStatus?: string;
  capStartAt?: string;
  capStartTimeLabel?: string;
  movieSlug: string;
  movieTitle: string;
  cinemaId: string;
  cinemaName: string;
  roomName: string;
  concessionId: string | null;
  concessionName: string | null;
  /** Ids of fixtures created this run (only set under E2E_FRESH_FIXTURES=1); teardown retires them. */
  createdFixtures?: {
    movieId?: string;
    cinemaId?: string;
    roomId?: string;
    concessionId?: string;
    priceListIds?: string[];
  };
  orders: TrackedOrder[];
}

const STATE_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '.run-state.json');

export function statePath(): string {
  return STATE_PATH;
}

export function writeRunState(state: RunState): void {
  mkdirSync(dirname(STATE_PATH), { recursive: true });
  writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

export function readRunState(): RunState {
  if (!existsSync(STATE_PATH)) {
    throw new Error(`Run state missing at ${STATE_PATH}; global setup did not run?`);
  }
  return JSON.parse(readFileSync(STATE_PATH, 'utf8')) as RunState;
}

export function trackOrder(order: TrackedOrder): void {
  const state = readRunState();
  const existing = state.orders.findIndex((o) => o.orderId === order.orderId);
  if (existing >= 0) state.orders[existing] = order;
  else state.orders.push(order);
  writeRunState(state);
}
