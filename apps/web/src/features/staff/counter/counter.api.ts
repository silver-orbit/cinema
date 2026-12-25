import {
  collectOrderConcessions as apiCollectOrderConcessions,
  getPrintableTickets as apiGetPrintableTickets,
  lookupCounterOrder as apiLookupCounterOrder,
} from '@/api/generated/endpoints/orders/orders';
import type {
  ConcessionCollectionDto,
  CounterOrderDto,
  PrintableTicketsDto,
  PrintableTicketsDtoTicketsItem,
} from '@/api/generated/model';

export type CounterOrder = CounterOrderDto;
export type PrintableTickets = PrintableTicketsDto;
export type PrintableTicket = PrintableTicketsDtoTicketsItem;
export type ConcessionCollection = ConcessionCollectionDto;

/** Client-side timeout so a hung collect request does not wedge the counter. */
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

function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new CounterTimeoutError());
    }, timeoutMs);
    run(controller.signal).then(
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

export function lookupOrder(
  input: { bookingCode: string },
  opts: { timeoutMs?: number } = {},
): Promise<CounterOrder> {
  const bookingCode = normalizeBookingCode(input.bookingCode);
  return withTimeout(
    (signal) => apiLookupCounterOrder({ bookingCode }, { signal }).then((res) => res.data),
    opts.timeoutMs ?? COUNTER_CLIENT_TIMEOUT_MS,
  );
}

export function fetchPrintableTickets(
  input: { orderId: string },
  opts: { timeoutMs?: number } = {},
): Promise<PrintableTickets> {
  return withTimeout(
    (signal) => apiGetPrintableTickets(input.orderId, { signal }).then((res) => res.data),
    opts.timeoutMs ?? COUNTER_CLIENT_TIMEOUT_MS,
  );
}

export function collectConcessions(
  input: { orderId: string },
  opts: { timeoutMs?: number } = {},
): Promise<ConcessionCollection> {
  return withTimeout(
    (signal) => apiCollectOrderConcessions(input.orderId, { signal }).then((res) => res.data),
    opts.timeoutMs ?? COUNTER_CLIENT_TIMEOUT_MS,
  );
}
