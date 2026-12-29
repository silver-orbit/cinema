import {
  BILL_HOLD_MINUTES,
  CANCELLATION_TIERS,
  MAX_ORDER_SEATS,
  PAYMENT_WINDOW_MINUTES,
  type CancellationTier,
} from '@repo/contracts';
import { describe, expect, it } from 'vitest';
import { describeBookingPolicy, describeCancellationNow } from '@/prompts/booking-policy.prompt';
import { describeCalendar } from '@/prompts/calendar';
import { buildSystemPrompt } from '@/prompts/system.prompt';

describe('describeCalendar', () => {
  it('gives the time in Vietnam and names the coming days', () => {
    const calendar = describeCalendar(new Date('2026-12-24T18:30:00.000Z'));
    expect(calendar).toContain('it is Friday 2026-12-25, 01:30.');
    expect(calendar).toContain('Sunday 2026-12-27');
    expect(calendar).toContain('Next week: Monday 2026-12-28');
    expect(calendar).toContain('Saturday 2027-01-02');
  });

  it('has no rest of the week on a Sunday', () => {
    const calendar = describeCalendar(new Date('2026-12-27T05:00:00.000Z'));
    expect(calendar).toContain('it is Sunday 2026-12-27, 12:00. Next week: Monday 2026-12-28');
  });
});

describe('describeBookingPolicy', () => {
  it('quotes the rules that Core applies', () => {
    const policy = describeBookingPolicy();
    const [{ hours, percent }] = CANCELLATION_TIERS as [CancellationTier];
    expect(policy).toContain(`${percent}% when cancelled at least ${hours} hours before the show`);
    expect(policy).toContain(`held ${BILL_HOLD_MINUTES} minutes`);
    expect(policy).toContain(`${PAYMENT_WINDOW_MINUTES} minutes to pay`);
    expect(policy).toContain(`up to ${MAX_ORDER_SEATS} seats`);
    expect(policy).toContain('at most 10,000,000 VND');
  });

  it('knows the support contact and that chats are saved', () => {
    const policy = describeBookingPolicy();
    expect(policy).toContain('support@cinova.io.vn');
    expect(policy).toContain("saved to the customer's account");
  });

  it('names every tier and refuses only after the last one', () => {
    const policy = describeBookingPolicy([
      { hours: 48, percent: 90 },
      { hours: 12, percent: 50 },
    ]);
    expect(policy).toContain(
      '90% when cancelled at least 48 hours before the show, 50% when cancelled at least 12 hours',
    );
    expect(policy).toContain('less than 12 hours before the show');
  });
});

describe('describeCancellationNow', () => {
  it('gives the earliest show that can still be cancelled, in Vietnam time', () => {
    const [{ hours }] = CANCELLATION_TIERS as [CancellationTier];
    const showAt = new Date('2026-12-26T15:00:00+07:00');
    const now = new Date(showAt.getTime() - hours * 60 * 60 * 1000);
    expect(describeCancellationNow(now)).toContain('starts at 2026-12-26 15:00 or later');
  });

  it('spells out which hours left are too late', () => {
    const [{ hours }] = CANCELLATION_TIERS as [CancellationTier];
    expect(describeCancellationNow(new Date())).toMatch(
      new RegExp(`${hours - 1}, .*under ${hours} is too late.*; ${hours}, .*is in time`),
    );
  });
});

describe('buildSystemPrompt', () => {
  it('only changes at the end, so the provider can cache it', () => {
    const [first, second] = ['2026-12-25T08:00:00Z', '2026-12-26T09:00:00Z'].map((now) =>
      buildSystemPrompt(new Date(now)),
    );
    const start = (prompt: string) => prompt.slice(0, prompt.indexOf('In Vietnam it is'));
    expect(start(first!)).toBe(start(second!));
    expect(start(first!).length / first!.length).toBeGreaterThan(0.9);
  });
});
