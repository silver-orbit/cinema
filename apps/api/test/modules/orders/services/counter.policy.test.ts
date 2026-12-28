import { collectionBlock } from '@/modules/orders/services/counter.policy';
import { describe, expect, it } from 'vitest';

const screening = {
  startAt: new Date('2026-12-26T13:00:00Z'),
  endAt: new Date('2026-12-26T15:00:00Z'),
};
const order = {
  status: 'paid' as const,
  concessions: [{ concessionId: 'c1', concessionName: 'Cola', quantity: 1, unitAmount: 30000 }],
  concessionsCollectedAt: null,
};
const block = (overrides: Partial<Parameters<typeof collectionBlock>[0]>, now: string) =>
  collectionBlock({ ...order, ...overrides }, screening, new Date(now));

describe('collectionBlock', () => {
  it.each([
    [
      'exactly 24 hours before, while a refund is still possible',
      '2026-12-25T13:00:00.000Z',
      'outside_window',
    ],
    ['one millisecond later', '2026-12-25T13:00:00.001Z', null],
    ['during the screening', '2026-12-26T14:00:00.000Z', null],
    ['one millisecond before the end', '2026-12-26T14:59:59.999Z', null],
    ['exactly at the end', '2026-12-26T15:00:00.000Z', 'outside_window'],
  ])('%s', (_case, now, expected) => {
    expect(block({}, now)).toBe(expected);
  });

  it('gives the reason that matters most, before the window', () => {
    const early = '2026-12-01T00:00:00Z';
    const collectedAt = new Date();
    expect(block({ status: 'cancelled', concessionsCollectedAt: collectedAt }, early)).toBe(
      'not_paid',
    );
    expect(block({ concessionsCollectedAt: collectedAt }, early)).toBe('collected');
    expect(block({ concessions: [] }, early)).toBe('no_concessions');
  });
});
