import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CounterTimeoutError,
  collectConcessions,
  fetchPrintableTickets,
  lookupOrder,
  normalizeBookingCode,
} from '@/features/staff/counter/counter.api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('normalizeBookingCode', () => {
  it('trims, uppercases and drops spaces and dashes', () => {
    expect(normalizeBookingCode('  k7m2-p9xq-4t ')).toBe('K7M2P9XQ4T');
    expect(normalizeBookingCode('k7m2 p9xq 4t')).toBe('K7M2P9XQ4T');
  });
});

describe('counter API wrappers', () => {
  it('calls POST /admin/orders/lookup with normalized bookingCode only', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            message: 'OK',
            timestamp: '2026-12-26T12:00:00.000Z',
            data: {
              orderId: 'o-1',
              bookingCode: 'K7M2P9XQ4T',
              status: 'paid',
              screening: {
                showtimeId: 's-1',
                movieTitle: 'Dune',
                cinemaName: 'Cinema Q1',
                roomName: 'Room 2',
                startAt: '2026-12-26T13:00:00.000Z',
              },
              seats: [
                { seatLabel: 'A1', seatTypeCode: 'STANDARD', maxOccupancy: 1, checkedInAt: null },
              ],
              concessions: [{ label: 'Popcorn L', quantity: 1 }],
              concessionsCollectedAt: null,
              concessionsCollectedBy: null,
              canPrintTickets: true,
              canCollectConcessions: true,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const order = await lookupOrder({ bookingCode: ' k7m2-p9xq-4t ' });
    expect(order.bookingCode).toBe('K7M2P9XQ4T');
    expect(order.canPrintTickets).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/admin/orders/lookup');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ bookingCode: 'K7M2P9XQ4T' });
  });

  it('calls GET /admin/orders/:id/tickets and unwraps data', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            message: 'OK',
            timestamp: '2026-12-26T12:00:00.000Z',
            data: {
              bookingCode: 'K7M2P9XQ4T',
              screening: {
                showtimeId: 's-1',
                movieTitle: 'Dune',
                cinemaName: 'Cinema Q1',
                roomName: 'Room 2',
                startAt: '2026-12-26T13:00:00.000Z',
              },
              tickets: [
                {
                  ticketId: 't-1',
                  seatLabel: 'D5',
                  seatTypeCode: 'COUPLE',
                  maxOccupancy: 2,
                  status: 'issued',
                  ticketCode: 'K7M2P9XQ4TBCDEFG',
                  qrPayload: 'K7M2P9XQ4TBCDEFG',
                  issuedAt: '2026-12-24T03:00:00.000Z',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const printable = await fetchPrintableTickets({ orderId: 'o-1' });
    expect(printable.tickets).toHaveLength(1);
    expect(printable.tickets[0].ticketCode).toBe('K7M2P9XQ4TBCDEFG');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/admin/orders/o-1/tickets');
    expect(init.method).toBe('GET');
  });

  it('calls POST /admin/orders/:id/concessions/collect with no body', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            message: 'OK',
            timestamp: '2026-12-26T12:20:00.000Z',
            data: {
              orderId: 'o-1',
              concessionsCollectedAt: '2026-12-26T12:20:00.000Z',
              concessionsCollectedBy: { id: 'u-1', fullName: 'Le Thi Hoa' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const collected = await collectConcessions({ orderId: 'o-1' });
    expect(collected.concessionsCollectedBy.fullName).toBe('Le Thi Hoa');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/admin/orders/o-1/concessions/collect');
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
  });

  it('rejects with CounterTimeoutError when lookup exceeds timeoutMs', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const pending = lookupOrder({ bookingCode: 'K7M2P9XQ4T' }, { timeoutMs: 100 });
    const assertion = expect(pending).rejects.toBeInstanceOf(CounterTimeoutError);
    await vi.advanceTimersByTimeAsync(150);
    await assertion;
  });
});
