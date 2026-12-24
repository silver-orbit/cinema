import { ApiError } from '@/api/client';
import {
  FixtureAlreadyCollected,
  FixtureNoConcessions,
  FixtureNotFound,
  FixtureNotPaid,
  fixtureCollectConcessions,
  fixtureCollectTickets,
  fixtureLookup,
  type CounterOrder,
} from './counter.fixture';

export type { CounterOrder };

/** Client-side timeout — a hung collect must not leave the gate guessing. */
export const COUNTER_CLIENT_TIMEOUT_MS = 8_000;

export class CounterTimeoutError extends Error {
  constructor() {
    super('No response from server');
    this.name = 'CounterTimeoutError';
  }
}

/** Trim, uppercase, drop spaces and dashes. */
export function normalizeBookingCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '');
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new CounterTimeoutError()), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

const NOT_FOUND = () => new ApiError(404, 'ORDER.NOT_FOUND', 'Order not found');

function mapError(error: unknown): never {
  if (error instanceof FixtureNotFound) throw NOT_FOUND();
  if (error instanceof FixtureNotPaid)
    throw new ApiError(409, 'ORDER.NOT_PAID', 'This order has not been paid');
  if (error instanceof FixtureAlreadyCollected)
    throw new ApiError(409, 'COUNTER.ALREADY_COLLECTED', 'Already collected');
  if (error instanceof FixtureNoConcessions)
    throw new ApiError(422, 'COUNTER.NO_CONCESSIONS', 'No concessions in this order');
  throw error;
}

export function lookupOrder(
  input: { bookingCode: string; cinemaId: string },
  opts: { timeoutMs?: number } = {},
): Promise<CounterOrder> {
  const call = fixtureLookup({
    ...input,
    bookingCode: normalizeBookingCode(input.bookingCode),
  }).then((found) => {
    if (!found) throw NOT_FOUND();
    return found;
  }, mapError);
  return withTimeout(call, opts.timeoutMs ?? COUNTER_CLIENT_TIMEOUT_MS);
}

export function collectTickets(
  input: { orderId: string; cinemaId: string; idempotencyKey: string },
  opts: { timeoutMs?: number } = {},
): Promise<CounterOrder> {
  // The fixture ignores the key; the real API must make collection idempotent on it.
  const call = fixtureCollectTickets(input).catch(mapError);
  return withTimeout(call, opts.timeoutMs ?? COUNTER_CLIENT_TIMEOUT_MS);
}

export function collectConcessions(
  input: { orderId: string; cinemaId: string; idempotencyKey: string },
  opts: { timeoutMs?: number } = {},
): Promise<CounterOrder> {
  const call = fixtureCollectConcessions(input).catch(mapError);
  return withTimeout(call, opts.timeoutMs ?? COUNTER_CLIENT_TIMEOUT_MS);
}
