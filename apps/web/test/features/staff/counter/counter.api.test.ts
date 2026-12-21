import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '@/api/client';
import {
  collectConcessions,
  collectTickets,
  CounterTimeoutError,
  lookupOrder,
  normalizeBookingCode,
} from '@/features/staff/counter/counter.api';
import {
  DEMO_BOOKING_CODES,
  DEMO_CINEMA_ID,
  resetCounterFixture,
} from '@/features/staff/counter/counter.fixture';

const collect = { idempotencyKey: 'k', cinemaId: DEMO_CINEMA_ID };

beforeEach(resetCounterFixture);

describe('normalizeBookingCode', () => {
  it('trims, uppercases and strips spaces/dashes', () => {
    expect(normalizeBookingCode('  bkg-full 001  ')).toBe('BKGFULL001');
    expect(normalizeBookingCode('BKG-FULL-001')).toBe('BKGFULL001');
    expect(normalizeBookingCode('')).toBe('');
  });
});

describe('lookupOrder', () => {
  it('returns the paid order for a known code', async () => {
    const order = await lookupOrder({
      bookingCode: DEMO_BOOKING_CODES.FULL,
      cinemaId: DEMO_CINEMA_ID,
    });
    expect(order.status).toBe('paid');
    expect(order.ticketsCollectedAt).toBeNull();
    expect(order.concessions.length).toBeGreaterThan(0);
  });

  it('matches codes regardless of case, spaces and dashes', async () => {
    const order = await lookupOrder({
      bookingCode: ' bkg full 001 ',
      cinemaId: DEMO_CINEMA_ID,
    });
    expect(order.bookingCode).toBe(DEMO_BOOKING_CODES.FULL);
  });

  it('404s an unknown code and another cinema’s code identically', async () => {
    const unknown = lookupOrder({ bookingCode: 'NOPE-000', cinemaId: DEMO_CINEMA_ID });
    await expect(unknown).rejects.toMatchObject({
      status: 404,
      code: 'ORDER.NOT_FOUND',
      message: 'Order not found',
    });
    const other = lookupOrder({ bookingCode: DEMO_BOOKING_CODES.OTHER, cinemaId: DEMO_CINEMA_ID });
    await expect(other).rejects.toMatchObject({ status: 404, code: 'ORDER.NOT_FOUND' });
    await expect(unknown).rejects.toBeInstanceOf(ApiError);
  });
});

describe('collect', () => {
  it('collectTickets marks the order and a second call 409s', async () => {
    const updated = await collectTickets({
      ...collect,
      orderId: `o-${DEMO_BOOKING_CODES.FULL}`,
    });
    expect(updated.ticketsCollectedAt).toBeTruthy();
    expect(updated.ticketsCollectedBy).toBe('Demo Staff');
    await expect(
      collectTickets({ ...collect, orderId: `o-${DEMO_BOOKING_CODES.FULL}` }),
    ).rejects.toMatchObject({ status: 409, code: 'COUNTER.ALREADY_COLLECTED' });
  });

  it('collect persists across lookups (in-memory state)', async () => {
    await collectConcessions({ ...collect, orderId: `o-${DEMO_BOOKING_CODES.FULL}` });
    const order = await lookupOrder({
      bookingCode: DEMO_BOOKING_CODES.FULL,
      cinemaId: DEMO_CINEMA_ID,
    });
    expect(order.concessionsCollectedAt).toBeTruthy();
    expect(order.ticketsCollectedAt).toBeNull();
  });

  it('collecting concessions on a seats-only order 422s', async () => {
    await expect(
      collectConcessions({ ...collect, orderId: `o-${DEMO_BOOKING_CODES.SEATS}` }),
    ).rejects.toMatchObject({ status: 422, code: 'COUNTER.NO_CONCESSIONS' });
  });

  it('collecting an unpaid order 409s with ORDER.NOT_PAID', async () => {
    await expect(
      collectTickets({ ...collect, orderId: `o-${DEMO_BOOKING_CODES.PENDING}` }),
    ).rejects.toMatchObject({ status: 409, code: 'ORDER.NOT_PAID' });
  });

  it('the RACE order flips to collected and 409s', async () => {
    await expect(
      collectTickets({ ...collect, orderId: `o-${DEMO_BOOKING_CODES.RACE}` }),
    ).rejects.toMatchObject({ status: 409, code: 'COUNTER.ALREADY_COLLECTED' });
    const order = await lookupOrder({
      bookingCode: DEMO_BOOKING_CODES.RACE,
      cinemaId: DEMO_CINEMA_ID,
    });
    expect(order.ticketsCollectedBy).toBe('Mai Tran');
  });

  it('the TIMEOUT order exceeds the client timeout', async () => {
    await expect(
      collectTickets(
        { ...collect, orderId: `o-${DEMO_BOOKING_CODES.TIMEOUT}` },
        { timeoutMs: 50 },
      ),
    ).rejects.toBeInstanceOf(CounterTimeoutError);
  });
});
