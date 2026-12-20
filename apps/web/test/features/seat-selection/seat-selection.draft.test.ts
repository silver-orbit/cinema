// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  readSeatDraft,
  updateSeatDraft,
  clearSeatDraft,
} from '@/features/seat-selection/seat-selection.draft';

const SID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OID_A = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OID_B = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SEAT_1 = '00000000-0000-4000-8000-000000000001';
const SEAT_2 = '00000000-0000-4000-8000-000000000002';
const CONC = '00000000-0000-4000-8000-0000000000c1';

beforeEach(() => sessionStorage.clear());

describe('seat-selection draft', () => {
  it('merges partial patches without touching other fields', () => {
    updateSeatDraft(SID, { seatIds: [SEAT_1], orderId: OID_A, version: 3 });
    updateSeatDraft(SID, { concessions: [{ concessionId: CONC, quantity: 2 }] });
    updateSeatDraft(SID, { contact: { name: 'N', email: 'e@x.co' } });
    const d = readSeatDraft(SID)!;
    expect(d.seatIds).toEqual([SEAT_1]);
    expect(d.orderId).toBe(OID_A);
    expect(d.version).toBe(3);
    expect(d.concessions).toEqual([{ concessionId: CONC, quantity: 2 }]);
    expect(d.contact).toEqual({ name: 'N', email: 'e@x.co' });
  });

  it('resets flow state when orderId changes (edit draft -> fresh flow)', () => {
    updateSeatDraft(SID, {
      seatIds: [SEAT_1],
      orderId: OID_A,
      version: 3,
      concessions: [{ concessionId: CONC, quantity: 2 }],
      contact: { name: 'N', email: 'e@x.co' },
      idempotency: { key: crypto.randomUUID(), payloadHash: 'h' },
    });
    // seat page Continue in a fresh (non-edit) flow clears orderId
    updateSeatDraft(SID, { seatIds: [SEAT_2], orderId: null, version: null });
    const d = readSeatDraft(SID)!;
    expect(d.orderId).toBeUndefined();
    expect(d.version).toBeUndefined();
    expect(d.concessions).toBeUndefined();
    expect(d.contact).toBeUndefined();
    expect(d.idempotency).toBeUndefined();
    expect(d.seatIds).toEqual([SEAT_2]);
  });

  it('resets flow state when orderId changes to a different order', () => {
    updateSeatDraft(SID, {
      seatIds: [SEAT_1],
      orderId: OID_A,
      concessions: [{ concessionId: CONC, quantity: 1 }],
      contact: { name: 'N', email: 'e@x.co' },
    });
    updateSeatDraft(SID, { seatIds: [SEAT_1, SEAT_2], orderId: OID_B, version: 7 });
    const d = readSeatDraft(SID)!;
    expect(d.orderId).toBe(OID_B);
    expect(d.version).toBe(7);
    expect(d.concessions).toBeUndefined();
    expect(d.contact).toBeUndefined();
  });

  it('keeps flow state while orderId is unchanged and when patches omit orderId', () => {
    updateSeatDraft(SID, {
      seatIds: [SEAT_1],
      orderId: OID_A,
      concessions: [{ concessionId: CONC, quantity: 1 }],
      contact: { name: 'N', email: 'e@x.co' },
    });
    // wizard patch without orderId — no reset
    updateSeatDraft(SID, { concessions: [{ concessionId: CONC, quantity: 5 }] });
    let d = readSeatDraft(SID)!;
    expect(d.orderId).toBe(OID_A);
    expect(d.contact).toEqual({ name: 'N', email: 'e@x.co' });
    // same orderId re-patch — no reset
    updateSeatDraft(SID, { seatIds: [SEAT_1], orderId: OID_A });
    d = readSeatDraft(SID)!;
    expect(d.contact).toEqual({ name: 'N', email: 'e@x.co' });
    expect(d.concessions).toEqual([{ concessionId: CONC, quantity: 5 }]);
  });

  it('drops stored idempotency when seatIds change but keeps it otherwise', () => {
    const idem = { key: crypto.randomUUID(), payloadHash: 'h' };
    updateSeatDraft(SID, { seatIds: [SEAT_1] });
    updateSeatDraft(SID, { idempotency: idem });
    updateSeatDraft(SID, { contact: { name: 'N', email: 'e@x.co' } });
    expect(readSeatDraft(SID)!.idempotency).toEqual(idem);
    updateSeatDraft(SID, { seatIds: [SEAT_1, SEAT_2] });
    expect(readSeatDraft(SID)!.idempotency).toBeUndefined();
  });

  it('clearSeatDraft removes the stored draft', () => {
    updateSeatDraft(SID, { seatIds: [SEAT_1] });
    clearSeatDraft(SID);
    expect(readSeatDraft(SID)).toBeNull();
  });
});
