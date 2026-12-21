import { describe, expect, it, vi } from 'vitest';
import {
  CheckInTimeoutError,
  checkInTicket,
  normalizeTicketCode,
  parseScannedPayload,
  verifyTicket,
} from '@/features/staff/check-in/check-in.api';
import { DEMO_CINEMA_ID, resetCheckInFixture } from '@/features/staff/check-in/check-in.fixture';

const OTHER_CINEMA = '00000000-0000-4000-8000-000000000099';
const OTHER_SHOWTIME = '00000000-0000-4000-8000-000000000098';

describe('normalizeTicketCode', () => {
  it('trims, uppercases and strips spaces and dashes', () => {
    expect(normalizeTicketCode('  cts-valid-0001 ')).toBe('CTSVALID0001');
    expect(normalizeTicketCode('cts valid 0001')).toBe('CTSVALID0001');
    expect(normalizeTicketCode('CTS-VALID-0001')).toBe('CTSVALID0001');
  });
});

describe('parseScannedPayload', () => {
  it('returns a plain code unchanged (normalized)', () => {
    expect(parseScannedPayload(' cts-valid-0001 ')).toBe('CTSVALID0001');
  });

  it('extracts the code field from a JSON payload', () => {
    expect(parseScannedPayload('{"code":"cts-valid-0001"}')).toBe('CTSVALID0001');
    expect(parseScannedPayload('{"t":"cts-cxl-0003"}')).toBe('CTSCXL0003');
  });

  it('extracts the code param from a URL payload', () => {
    expect(parseScannedPayload('https://tickets.example.com/check?code=CTS-VALID-0001')).toBe(
      'CTSVALID0001',
    );
    expect(parseScannedPayload('https://t.example.com/?t=cts-used-0002')).toBe('CTSUSED0002');
  });

  it('falls back to the last URL path segment', () => {
    expect(parseScannedPayload('https://t.example.com/t/cts-race-0007')).toBe('CTSRACE0007');
  });
});

describe('fixture verify/check-in', () => {
  it('returns valid with ticket details for a known code', async () => {
    resetCheckInFixture();
    const result = await verifyTicket({ code: 'CTSVALID0001', cinemaId: DEMO_CINEMA_ID });
    expect(result.status).toBe('valid');
    if (result.status === 'valid') {
      expect(result.ticket.ticketCodeSuffix).toBe('0001');
      expect(result.ticket.seatLabel).toBe('H7');
    }
  });

  it('reports already_used for a code that was checked in', async () => {
    resetCheckInFixture();
    const result = await verifyTicket({ code: 'CTSUSED0002', cinemaId: DEMO_CINEMA_ID });
    expect(result.status).toBe('already_used');
  });

  it('turns a checked-in code into already_used on a second verify (in-memory state)', async () => {
    resetCheckInFixture();
    const first = await verifyTicket({ code: 'CTSVALID0009', cinemaId: DEMO_CINEMA_ID });
    expect(first.status).toBe('valid');
    if (first.status !== 'valid') return;
    const checkIn = await checkInTicket({
      ticketId: first.ticket.ticketId,
      idempotencyKey: 'k1',
    });
    expect(checkIn.status).toBe('checked_in');
    const second = await verifyTicket({ code: 'CTSVALID0009', cinemaId: DEMO_CINEMA_ID });
    expect(second.status).toBe('already_used');
  });

  it('reports cancelled', async () => {
    const result = await verifyTicket({ code: 'CTSCXL0003', cinemaId: DEMO_CINEMA_ID });
    expect(result.status).toBe('cancelled');
  });

  it('reports wrong_cinema without leaking ticket details', async () => {
    const result = await verifyTicket({ code: 'CTSOTHER0004', cinemaId: DEMO_CINEMA_ID });
    expect(result.status).toBe('wrong_cinema');
    expect(result).not.toHaveProperty('ticket');
  });

  it('reports wrong_cinema when the gate cinema differs', async () => {
    const result = await verifyTicket({ code: 'CTSVALID0001', cinemaId: OTHER_CINEMA });
    expect(result.status).toBe('wrong_cinema');
  });

  it('reports wrong_showtime when a showtime is selected and differs', async () => {
    const result = await verifyTicket({
      code: 'CTSWRONGSHOW0005',
      cinemaId: DEMO_CINEMA_ID,
      showtimeId: OTHER_SHOWTIME,
    });
    expect(result.status).toBe('wrong_showtime');
    if (result.status === 'wrong_showtime') {
      expect(result.ticket.showtimeStartAt).toBeTruthy();
    }
  });

  it('reports invalid for unknown codes', async () => {
    const result = await verifyTicket({ code: 'NOPE', cinemaId: DEMO_CINEMA_ID });
    expect(result.status).toBe('invalid');
  });

  it('times out on the timeout code', async () => {
    vi.useFakeTimers();
    try {
      const pending = verifyTicket(
        { code: 'CTSTIMEOUT0006', cinemaId: DEMO_CINEMA_ID },
        { timeoutMs: 100 },
      );
      const assertion = expect(pending).rejects.toBeInstanceOf(CheckInTimeoutError);
      await vi.advanceTimersByTimeAsync(200);
      await assertion;
    } finally {
      vi.useRealTimers();
    }
  });

  it('maps a check-in conflict to already_used (RACE code)', async () => {
    resetCheckInFixture();
    const verified = await verifyTicket({ code: 'CTSRACE0007', cinemaId: DEMO_CINEMA_ID });
    expect(verified.status).toBe('valid');
    if (verified.status !== 'valid') return;
    const result = await checkInTicket({
      ticketId: verified.ticket.ticketId,
      idempotencyKey: 'k2',
    });
    expect(result.status).toBe('already_used');
    expect(result.checkedInAt).toBeTruthy();
  });
});
