import {
  refundAccountNeededEmailSchema,
  refundCompletedEmailSchema,
  refundRequestedEmailSchema,
  sendEmailBodySchema,
} from '@repo/backend';
import { describe, expect, it } from 'vitest';
import { renderEmailTemplate } from '@/services/emails.templates';

const screening = {
  movieTitle: 'Dune: Part Two <IMAX>',
  cinemaName: 'Cinema District 1',
  roomName: 'Hall 1',
  startsAt: '2026-12-26T13:00:00.000Z',
};

describe('refund email schemas', () => {
  it('accepts valid payloads and rejects extra fields or unmasked account numbers', () => {
    expect(
      refundRequestedEmailSchema.safeParse({
        bookingCode: 'K7M2P9XQ4T',
        screening,
        amount: 184000,
        percent: 80,
        accountNumberMasked: '******6789',
      }).success,
    ).toBe(true);

    expect(
      refundRequestedEmailSchema.safeParse({
        bookingCode: 'K7M2P9XQ4T',
        screening,
        amount: 184000,
        percent: 80,
        accountNumberMasked: '0123456789',
      }).success,
    ).toBe(false);

    expect(
      sendEmailBodySchema.safeParse({
        to: 'guest@cinema.local',
        idempotencyKey: 'refund-1:requested',
        template: 'refund-completed',
        data: {
          bookingCode: 'K7M2P9XQ4T',
          amount: 184000,
          transactionRef: 'FT26358123456',
          accountNumberMasked: '******6789',
        },
        extra: true,
      }).success,
    ).toBe(false);

    expect(
      refundAccountNeededEmailSchema.safeParse({
        bookingCode: 'K7M2P9XQ4T',
        amount: 230000,
        reason: null,
        latePaymentReason: 'order_expired',
      }).success,
    ).toBe(true);

    expect(
      refundCompletedEmailSchema.safeParse({
        bookingCode: 'K7M2P9XQ4T',
        amount: 184000,
        transactionRef: 'FT26358123456',
        accountNumberMasked: '******6789',
      }).success,
    ).toBe(true);
  });
});

describe('refund email templates', () => {
  it('matches snapshot for refund-requested (HTML and text)', () => {
    const rendered = renderEmailTemplate(
      'refund-requested',
      {
        bookingCode: 'K7M2P9XQ4T',
        screening,
        amount: 184000,
        percent: 80,
        accountNumberMasked: '******6789',
      },
      'guest@cinema.local',
    );

    expect(rendered.subject).toBe('Refund request received (K7M2P9XQ4T)');
    expect(rendered.text).toContain('20:00, 26/12/2026 (GMT+7)');
    expect(rendered.text).toContain('184.000 VND (80%)');
    expect(rendered.text).toContain('******6789');
    expect(rendered.text).not.toMatch(/https?:\/\//);
    expect(rendered.text).not.toMatch(/you cancelled/i);
    expect(rendered.html).toContain('&lt;IMAX&gt;');
    expect(rendered.html).not.toContain('href=');
    expect(rendered).toMatchSnapshot();
  });

  it('matches snapshot for refund-completed (HTML and text)', () => {
    const rendered = renderEmailTemplate(
      'refund-completed',
      {
        bookingCode: 'K7M2P9XQ4T',
        amount: 184000,
        transactionRef: 'FT26358123456',
        accountNumberMasked: '******6789',
      },
      'guest@cinema.local',
    );

    expect(rendered.subject).toBe('Refund completed (K7M2P9XQ4T)');
    expect(rendered.text).toContain('184.000 VND');
    expect(rendered.text).toContain('FT26358123456');
    expect(rendered.text).toContain('******6789');
    expect(rendered.text).not.toMatch(/https?:\/\//);
    expect(rendered.html).not.toContain('href=');
    expect(rendered).toMatchSnapshot();
  });

  it('matches snapshot for refund-account-needed on account issue (HTML and text)', () => {
    const rendered = renderEmailTemplate(
      'refund-account-needed',
      {
        bookingCode: 'K7M2P9XQ4T',
        amount: 184000,
        reason: 'Account number does not exist <check>',
        latePaymentReason: null,
      },
      'guest@cinema.local',
    );

    expect(rendered.subject).toBe('Action needed: bank account for refund (K7M2P9XQ4T)');
    expect(rendered.text).toContain('184.000 VND');
    expect(rendered.text).toContain('Reason: Account number does not exist <check>');
    expect(rendered.text).not.toMatch(/https?:\/\//);
    expect(rendered.html).toContain('&lt;check&gt;');
    expect(rendered.html).not.toContain('href=');
    expect(rendered).toMatchSnapshot();
  });

  it('explains each late payment reason accurately', () => {
    const cases = [
      { reason: 'order_expired' as const, phrase: 'expired, so no tickets were issued' },
      {
        reason: 'seats_released' as const,
        phrase: 'seats were released, so no tickets were issued',
      },
      { reason: 'order_cancelled' as const, phrase: 'order was cancelled' },
      { reason: 'additional_payment' as const, phrase: 'existing tickets remain valid' },
    ];

    for (const item of cases) {
      const rendered = renderEmailTemplate(
        'refund-account-needed',
        {
          bookingCode: 'K7M2P9XQ4T',
          amount: 230000,
          reason: null,
          latePaymentReason: item.reason,
        },
        'guest@cinema.local',
      );
      expect(rendered.text).toContain(item.phrase);
      expect(rendered.text).not.toContain('Reason:');
    }
  });
});
