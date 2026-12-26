import {
  BILL_HOLD_MINUTES,
  CANCELLATION_TIERS,
  PAYMENT_WINDOW_MINUTES,
  type CancellationTier,
} from '@repo/contracts';
import { describe, expect, it } from 'vitest';
import { describeBookingPolicy } from '@/prompts/booking-policy.prompt';
import { describeCalendar } from '@/prompts/calendar';
import { buildSystemPrompt } from '@/prompts/system.prompt';

describe('describeCalendar', () => {
  it('gives the time in Vietnam and names the coming days', () => {
    const calendar = describeCalendar(new Date('2026-12-24T18:30:00.000Z'));
    expect(calendar).toContain('it is Friday 2026-12-25, 01:30.');
    expect(calendar).toContain('Sunday 2026-12-27');
    expect(calendar).toContain('Thursday 2026-12-31');
  });
});

describe('describeBookingPolicy', () => {
  it('quotes the rules that Core applies', () => {
    const policy = describeBookingPolicy();
    const [{ hours, percent }] = CANCELLATION_TIERS as [CancellationTier];
    expect(policy).toContain(`${percent}% when cancelled at least ${hours} hours before the show`);
    expect(policy).toContain(`held ${BILL_HOLD_MINUTES} minutes`);
    expect(policy).toContain(`${PAYMENT_WINDOW_MINUTES} minutes to pay`);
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
