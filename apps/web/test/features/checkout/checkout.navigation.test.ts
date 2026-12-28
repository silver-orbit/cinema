// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildTicketsPath,
  forgetPaymentOrder,
  readPaymentOrder,
  rememberPaymentOrder,
} from '@/features/checkout/checkout.navigation';

const ORDER_ID = '4aade7a2-d45b-4a36-83df-f060bf1dbd5e';
const OTHER_ID = 'fdb02719-bdc6-4855-b25c-71889da36724';
const STORE_KEY = 'cts.checkout.paymentOrder';
const TWO_HOURS = 2 * 60 * 60 * 1000;

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('payment order store', () => {
  it('remembers and reads back the order id', () => {
    rememberPaymentOrder(ORDER_ID);
    expect(readPaymentOrder()).toBe(ORDER_ID);
  });

  it('stores only the order id — no tokens, amounts or contact details', () => {
    rememberPaymentOrder(ORDER_ID);
    const raw = window.sessionStorage.getItem(STORE_KEY);
    expect(raw).not.toBeNull();
    expect(Object.keys(JSON.parse(raw!)).sort()).toEqual(['orderId', 'savedAt']);
  });

  it('keeps entries valid just under 2 hours and expires them at exactly 2 hours', () => {
    const now = Date.now();
    window.sessionStorage.setItem(
      STORE_KEY,
      JSON.stringify({ orderId: ORDER_ID, savedAt: now - TWO_HOURS + 1 }),
    );
    expect(readPaymentOrder(now)).toBe(ORDER_ID);

    window.sessionStorage.setItem(
      STORE_KEY,
      JSON.stringify({ orderId: ORDER_ID, savedAt: now - TWO_HOURS }),
    );
    expect(readPaymentOrder(now)).toBeNull();
  });

  it('rejects corrupted entries', () => {
    window.sessionStorage.setItem(STORE_KEY, 'not-json{');
    expect(readPaymentOrder()).toBeNull();

    window.sessionStorage.setItem(STORE_KEY, JSON.stringify({ orderId: 'not-a-uuid', savedAt: 1 }));
    expect(readPaymentOrder()).toBeNull();

    window.sessionStorage.setItem(STORE_KEY, JSON.stringify({ orderId: ORDER_ID }));
    expect(readPaymentOrder()).toBeNull();
  });

  it('degrades gracefully when storage throws (private mode)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => rememberPaymentOrder(ORDER_ID)).not.toThrow();

    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readPaymentOrder()).toBeNull();
    expect(() => forgetPaymentOrder(ORDER_ID)).not.toThrow();
  });

  it('forgets only the matching order id', () => {
    rememberPaymentOrder(ORDER_ID);
    forgetPaymentOrder(OTHER_ID);
    expect(readPaymentOrder()).toBe(ORDER_ID);

    forgetPaymentOrder(ORDER_ID);
    expect(readPaymentOrder()).toBeNull();
  });
});

it('opens the same checkout for guests and customers', () => {
  expect(buildTicketsPath(ORDER_ID)).toBe(`/checkout/${ORDER_ID}#tickets`);
});
it('ignores another tab’s legacy local storage entry', () => {
  window.localStorage.setItem(
    STORE_KEY,
    JSON.stringify({ orderId: OTHER_ID, savedAt: Date.now() }),
  );
  expect(readPaymentOrder()).toBeNull();
  window.localStorage.removeItem(STORE_KEY);
});
