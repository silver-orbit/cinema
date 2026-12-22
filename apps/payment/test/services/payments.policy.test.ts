import { expect, it } from 'vitest';
import type { Payment } from '@/model/payments.model';
import {
  reconcile,
  missingLink,
  resolvePaymentDeadlines,
  settled,
} from '@/services/payments.policy';
import type { GatewayLink } from '@/services/payments.ports';

const row: Payment = {
  revision: '1',
  id: 'payment',
  orderId: 'order',
  amount: 120,
  provider: 'mock',
  providerOrderCode: 'ref-1',
  providerRef: null,
  checkoutUrl: null,
  status: 'pending',
  qr: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  expiresAt: new Date(1000),
  providerExpiresAt: new Date(1000),
};
const link: GatewayLink = {
  reference: 'ref-1',
  providerRef: 'remote',
  state: 'pending',
  amount: 120,
  checkoutUrl: 'https://example.org/pay',
};

it.each(['unknown', 'in_progress', 'pending'] as const)(
  'records a missing ref before blocking %s',
  (state) => {
    const remote = { ...link, state, amountPaid: 0 };
    const decision = reconcile(row, remote, 'lookup', true);
    expect(decision).toMatchObject({
      write: { kind: 'attach', status: 'pending' },
      outcome: { kind: 'error', reason: state === 'pending' ? 'pending_expired' : state },
    });
    expect(
      reconcile({ ...row, providerRef: 'remote' }, remote, 'lookup', true).write,
    ).toMatchObject({ checkoutUrl: null });
  },
);
it.each(['failed', 'expired'] as const)('only rolls over a confirmed %s on lookup', (state) => {
  const remote = { ...link, state, amountPaid: 0 };
  expect(reconcile(row, remote, 'create', false)).toEqual({
    outcome: { kind: 'error', reason: 'unexpected_initial_state' },
  });
  expect(reconcile(row, remote, 'lookup', false)).toMatchObject({
    write: { kind: 'attach', status: state },
    outcome: { kind: 'next' },
  });
  expect(reconcile({ ...row, providerRef: 'remote' }, remote, 'lookup', false)).toEqual({
    write: { kind: 'status', status: state },
    outcome: { kind: 'next' },
  });
});

it.each(['failed', 'expired'] as const)(
  'requires explicit evidence of zero paid for %s',
  (state) => {
    const cached = { ...row, providerRef: link.providerRef, checkoutUrl: link.checkoutUrl };
    expect(
      reconcile(cached, { ...link, state, amountRemaining: row.amount }, 'lookup', false),
    ).toMatchObject({
      write: { kind: 'attach', status: 'pending', checkoutUrl: null },
      outcome: { kind: 'error', reason: 'unknown' },
    });
  },
);

it('never writes an inconsistent settlement, even if reported paid', () => {
  for (const changes of [
    { amount: 121 },
    { amountPaid: 100 },
    { amountRemaining: 1 },
    { reference: 'another' },
    { providerRef: 'another' },
  ]) {
    const decision = reconcile(
      { ...row, providerRef: 'remote' },
      { ...link, state: 'paid', ...changes },
      'lookup',
      true,
    );
    expect(decision.write).toBeUndefined();
    expect(decision.outcome.kind).toBe('error');
  }
});

it('distinguishes local expiration and missing links at the exact boundary', () => {
  const attached = { ...row, providerRef: 'remote', checkoutUrl: link.checkoutUrl };
  expect(settled(attached)).toBeNull();
  expect(settled({ ...attached, status: 'succeeded' })).not.toBeNull();
  expect(missingLink(attached, true)?.outcome.kind).toBe('error');
  expect(missingLink(row, true)?.outcome.kind).toBe('error');
  expect(missingLink(row, false)).toBeNull();
});

it('ignores retry deadlines and preserves the earliest window for each stored limit', () => {
  const attempts = [
    { expiresAt: new Date(300_000), providerExpiresAt: new Date(360_000) },
    { expiresAt: new Date(310_000), providerExpiresAt: new Date(350_000) },
  ];
  const legacyRetry = { expiresAt: new Date(250_000).toISOString() };
  expect(resolvePaymentDeadlines(legacyRetry, attempts)).toEqual({
    expiresAt: new Date(300_000),
    providerExpiresAt: new Date(350_000),
  });
});

it('caps checkout at an earlier provider deadline and never rounds a deadline up', () => {
  const expiresAt = new Date(1_500);
  const input = { expiresAt: expiresAt.toISOString() };
  const earlier = new Date(1_000);
  expect(resolvePaymentDeadlines(input, [], () => earlier)).toEqual({
    expiresAt: earlier,
    providerExpiresAt: earlier,
  });
  expect(resolvePaymentDeadlines(input, [], () => new Date(2_000))).toEqual({
    expiresAt,
    providerExpiresAt: expiresAt,
  });
});

it('carries, keeps, and retires qr across writes', () => {
  const qr = {
    format: 'url' as const,
    data: 'https://example.org/qr',
    bankBin: null,
    accountNumber: null,
    accountName: null,
    transferNote: null,
  };
  // A create-verified pending link carries the provider qr.
  expect(reconcile(row, { ...link, qr }, 'create', false).write).toMatchObject({ qr });
  // A lookup without qr keeps the stored payload (undefined).
  expect(reconcile(row, link, 'lookup', false).write).toMatchObject({ qr: undefined });
  // Nothing left to pay once paid.
  expect(
    reconcile(row, { ...link, state: 'paid', amountPaid: 120, amountRemaining: 0 }, 'lookup', false)
      .write,
  ).toMatchObject({ qr: null });
  // Every branch that clears checkoutUrl retires the qr too.
  expect(
    reconcile(row, { ...link, state: 'expired', amountPaid: 0 }, 'lookup', false).write,
  ).toMatchObject({ checkoutUrl: null, qr: null });
  for (const state of ['in_progress', 'unknown', 'pending'] as const) {
    const expired = state === 'pending';
    const remote = { ...link, state, amountPaid: state === 'in_progress' ? 50 : 0 };
    expect(reconcile(row, remote, 'lookup', expired).write).toMatchObject({
      checkoutUrl: null,
      qr: null,
    });
  }
  expect(settled({ ...row, status: 'succeeded', checkoutUrl: link.checkoutUrl })?.qr).toBeNull();
});
