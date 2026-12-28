import { describe, expect, it } from 'vitest';
import {
  BOOKING_ACTIONS,
  bookingReducer,
  EMPTY_BOOKING,
  type BookingState,
} from '@/features/booking/booking.state';

const idempotency = { key: 'key-1', payloadHash: 'hash' };
const booking: BookingState = {
  orderId: undefined,
  version: undefined,
  seatIds: ['A1', 'A2'],
  concessions: [{ concessionId: 'popcorn', quantity: 2 }],
  contact: { name: 'An', email: 'an@example.com' },
  idempotency,
};

describe('bookingReducer', () => {
  it('starts empty when entering another flow', () => {
    const next = bookingReducer(booking, {
      type: BOOKING_ACTIONS.flowEntered,
      orderId: 'order-1',
      version: 3,
    });
    expect(next).toEqual({ ...EMPTY_BOOKING, orderId: 'order-1', version: 3 });
  });

  it('keeps every choice when entering the same flow again', () => {
    expect(bookingReducer(booking, { type: BOOKING_ACTIONS.flowEntered })).toEqual(booking);
  });

  it('drops the key but keeps the rest when seats change', () => {
    const next = bookingReducer(booking, {
      type: BOOKING_ACTIONS.seatsChanged,
      seatIds: ['A1', 'A3'],
    });
    expect(next).toEqual({ ...booking, seatIds: ['A1', 'A3'], idempotency: null });
  });

  it('keeps the key when the same seats come in another order', () => {
    const next = bookingReducer(booking, {
      type: BOOKING_ACTIONS.seatsChanged,
      seatIds: ['A2', 'A1'],
    });
    expect(next.idempotency).toEqual(idempotency);
  });

  it('removes lost seats, starting from the shown ones when untouched', () => {
    const action = { type: BOOKING_ACTIONS.seatsLost, seatIds: ['A1'], shown: ['A1', 'B1'] };
    expect(bookingReducer(booking, action)).toMatchObject({ seatIds: ['A2'], idempotency: null });
    expect(bookingReducer(EMPTY_BOOKING, action).seatIds).toEqual(['B1']);
  });

  it('sets a quantity and removes the item at zero', () => {
    const change = (quantity: number) =>
      bookingReducer(booking, {
        type: BOOKING_ACTIONS.concessionChanged,
        concessionId: 'popcorn',
        quantity,
        shown: [],
      }).concessions;
    expect(change(5)).toEqual([{ concessionId: 'popcorn', quantity: 5 }]);
    expect(change(0)).toEqual([]);
  });

  it('builds on the shown concessions while untouched', () => {
    const shown = [{ concessionId: 'popcorn', quantity: 2 }];
    const added = bookingReducer(EMPTY_BOOKING, {
      type: BOOKING_ACTIONS.concessionChanged,
      concessionId: 'cola',
      quantity: 1,
      shown,
    });
    expect(added.concessions).toEqual([...shown, { concessionId: 'cola', quantity: 1 }]);
    const lost = bookingReducer(added, {
      type: BOOKING_ACTIONS.concessionsLost,
      concessionIds: ['popcorn'],
      shown,
    });
    expect(lost.concessions).toEqual([{ concessionId: 'cola', quantity: 1 }]);
  });

  it('drops only the rejected key', () => {
    const drop = (key: string) =>
      bookingReducer(booking, { type: BOOKING_ACTIONS.idempotencyKeyDropped, key }).idempotency;
    expect(drop('older-key')).toEqual(idempotency);
    expect(drop('key-1')).toBeNull();
  });
});
