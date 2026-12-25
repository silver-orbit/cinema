import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CheckInTimeoutError,
  checkInTicket,
  normalizeTicketCode,
  parseScannedPayload,
  verifyTicket,
} from '@/features/staff/check-in/check-in.api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('normalizeTicketCode', () => {
  it('trims, uppercases and strips spaces and dashes', () => {
    expect(normalizeTicketCode('  k7m2-p9xq-4tbc-defg ')).toBe('K7M2P9XQ4TBCDEFG');
    expect(normalizeTicketCode('k7m2 p9xq 4tbc defg')).toBe('K7M2P9XQ4TBCDEFG');
    expect(normalizeTicketCode('K7M2-P9XQ-4TBC-DEFG')).toBe('K7M2P9XQ4TBCDEFG');
  });
});

describe('parseScannedPayload', () => {
  it('returns a plain code unchanged (normalized)', () => {
    expect(parseScannedPayload(' k7m2-p9xq-4tbc-defg ')).toBe('K7M2P9XQ4TBCDEFG');
  });

  it('extracts the code field from a JSON payload', () => {
    expect(parseScannedPayload('{"code":"k7m2-p9xq-4tbc-defg"}')).toBe('K7M2P9XQ4TBCDEFG');
    expect(parseScannedPayload('{"t":"k7m2-p9xq-4tbc-defg"}')).toBe('K7M2P9XQ4TBCDEFG');
  });

  it('extracts the code param from a URL payload', () => {
    expect(parseScannedPayload('https://tickets.example.com/check?code=K7M2-P9XQ-4TBC-DEFG')).toBe(
      'K7M2P9XQ4TBCDEFG',
    );
    expect(parseScannedPayload('https://t.example.com/?t=k7m2-p9xq')).toBe('K7M2P9XQ');
  });

  it('falls back to the last URL path segment', () => {
    expect(parseScannedPayload('https://t.example.com/t/k7m2-p9xq')).toBe('K7M2P9XQ');
  });
});

describe('verifyTicket / checkInTicket API wrappers', () => {
  it('calls POST /admin/tickets/verify with only code and optional showtimeId', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            message: 'OK',
            timestamp: '2026-12-26T12:00:00.000Z',
            data: {
              result: 'valid',
              ticket: {
                ticketId: 't-1',
                ticketCodeSuffix: 'DEFG',
                seatLabel: 'D5',
                seatTypeCode: 'COUPLE',
                maxOccupancy: 2,
                screening: {
                  showtimeId: 's-1',
                  movieTitle: 'Dune',
                  cinemaName: 'Cinema Q1',
                  roomName: 'Room 2',
                  startAt: '2026-12-26T13:00:00.000Z',
                },
              },
              checkedInAt: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await verifyTicket({ code: 'K7M2P9XQ4TBCDEFG', showtimeId: 's-1' });
    expect(result.result).toBe('valid');
    expect(result.ticket?.seatLabel).toBe('D5');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/admin/tickets/verify');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      code: 'K7M2P9XQ4TBCDEFG',
      showtimeId: 's-1',
    });
  });

  it('calls POST /admin/tickets/:id/check-in with optional showtimeId only', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            message: 'OK',
            timestamp: '2026-12-26T12:31:05.000Z',
            data: {
              ticketId: 't-1',
              status: 'checked_in',
              checkedInAt: '2026-12-26T12:31:05.000Z',
              checkedInBy: { id: 'u-1', fullName: 'Le Thi Hoa' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await checkInTicket({ ticketId: 't-1' });
    expect(result.status).toBe('checked_in');
    expect(result.checkedInBy.fullName).toBe('Le Thi Hoa');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/admin/tickets/t-1/check-in');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({});
  });

  it('rejects with CheckInTimeoutError when verify exceeds timeoutMs', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {})),
    );
    const pending = verifyTicket({ code: 'K7M2P9XQ4TBCDEFG' }, { timeoutMs: 100 });
    const assertion = expect(pending).rejects.toBeInstanceOf(CheckInTimeoutError);
    await vi.advanceTimersByTimeAsync(150);
    await assertion;
  });
});
