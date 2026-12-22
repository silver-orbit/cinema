import { describe, expect, it } from 'vitest';
import { redactOutboxPayload, type OutboxMessage } from '@/model/emails.model';
import {
  isEmailExpired,
  MAX_SEND_ATTEMPTS,
  nextSendLease,
  planFailureOutcome,
  prepareDelivery,
  RETRY_BACKOFF_MINUTES,
  SEND_LEASE_MS,
} from '@/services/emails.policy';

describe('planFailureOutcome', () => {
  const now = new Date('2026-12-08T12:00:00.000Z');
  const minuteMs = 60 * 1000;

  it.each([
    { previousAttempts: 0, expectedAttempts: 1, backoffMinutes: 1 },
    { previousAttempts: 1, expectedAttempts: 2, backoffMinutes: 5 },
    { previousAttempts: 2, expectedAttempts: 3, backoffMinutes: 15 },
    { previousAttempts: 3, expectedAttempts: 4, backoffMinutes: 60 },
  ])(
    'schedules retry #$expectedAttempts after $backoffMinutes min when previousAttempts=$previousAttempts',
    ({ previousAttempts, expectedAttempts, backoffMinutes }) => {
      const outcome = planFailureOutcome(previousAttempts, now);

      expect(outcome).toEqual({
        status: 'pending',
        attempts: expectedAttempts,
        availableAt: new Date(now.getTime() + backoffMinutes * minuteMs),
      });
    },
  );

  it('transitions to failed once MAX_SEND_ATTEMPTS is reached', () => {
    expect(RETRY_BACKOFF_MINUTES).toEqual([1, 5, 15, 60]);
    expect(MAX_SEND_ATTEMPTS).toBe(5);

    expect(planFailureOutcome(4, now)).toEqual({
      status: 'failed',
      attempts: 5,
    });
    expect(planFailureOutcome(5, now)).toEqual({
      status: 'failed',
      attempts: 6,
    });
  });

  it('computes the in-flight send lease from now', () => {
    expect(nextSendLease(now)).toEqual(new Date(now.getTime() + SEND_LEASE_MS));
  });

  it('treats codes at or past createdAt + expiresInMinutes as expired', () => {
    const expiresAt = new Date(now.getTime() + 10 * minuteMs);
    expect(isEmailExpired(now, 10, new Date(expiresAt.getTime() - 1))).toBe(false);
    expect(isEmailExpired(now, 10, expiresAt)).toBe(true);
    expect(isEmailExpired(now, 10, new Date(expiresAt.getTime() + 1))).toBe(true);
  });
});

describe('redactOutboxPayload', () => {
  it('strips the OTP code without mutating the original payload', () => {
    const original = {
      fullName: 'Nguyen Van A',
      code: '987654',
      expiresInMinutes: 10,
    };

    const redacted = redactOutboxPayload(original);

    expect(redacted).toEqual({
      fullName: 'Nguyen Van A',
      expiresInMinutes: 10,
    });
    expect(redacted).not.toHaveProperty('code');
    expect(original.code).toBe('987654');
  });

  it('strips ticketCode and qrPayload from booking-ticket payloads without mutating the original', () => {
    const original = {
      bookingCode: 'BK-01',
      tickets: [
        { seatLabel: 'A1', ticketCode: 'TCK-1', qrPayload: 'SECRET-QR-1' },
        { seatLabel: 'A2', ticketCode: 'TCK-2', qrPayload: 'SECRET-QR-2' },
      ],
    };

    const redacted = redactOutboxPayload(original);

    expect(redacted).toEqual({
      bookingCode: 'BK-01',
      tickets: [{ seatLabel: 'A1' }, { seatLabel: 'A2' }],
    });
    expect(original.tickets[0]!.ticketCode).toBe('TCK-1');
    expect(original.tickets[0]!.qrPayload).toBe('SECRET-QR-1');
  });
});

describe('prepareDelivery (booking-ticket)', () => {
  const baseMessage: OutboxMessage = {
    id: 'msg-1',
    idempotencyKey: 'ticket-1',
    type: 'booking-ticket',
    recipient: 'user@cinema.local',
    payload: {
      bookingCode: 'BK-01',
      screening: {
        movieTitle: 'Interstellar',
        cinemaName: 'Cinema Q1',
        roomName: 'Room 1',
        startsAt: '2026-12-25T12:00:00.000Z',
      },
      tickets: [{ seatLabel: 'C4', ticketCode: 'TCK-C4', qrPayload: 'QR-C4' }],
    },
    status: 'pending',
    attempts: 0,
    lastError: null,
    availableAt: new Date('2026-12-08T12:00:00.000Z'),
    sentAt: null,
    createdAt: new Date('2026-12-08T12:00:00.000Z'),
    updatedAt: new Date('2026-12-08T12:00:00.000Z'),
  };

  it('returns ready for valid booking-ticket payloads even hours after createdAt', () => {
    const later = new Date('2026-12-09T12:00:00.000Z');
    const result = prepareDelivery(baseMessage, later);

    expect(result).toEqual({
      kind: 'ready',
      template: 'booking-ticket',
      data: baseMessage.payload,
    });
  });

  it('returns invalid when bookingCode or tickets are missing', () => {
    const result = prepareDelivery(
      { ...baseMessage, payload: { bookingCode: 'BK-01' } },
      new Date(),
    );
    expect(result).toEqual({ kind: 'invalid' });
  });
});

it('accepts guest lookup codes without an account and expires them at ten minutes', () => {
  const createdAt = new Date();
  const message: OutboxMessage = {
    id: 'guest',
    idempotencyKey: 'guest',
    type: 'booking-lookup-otp',
    recipient: 'guest@example.com',
    payload: { code: '012345', expiresInMinutes: 10 },
    status: 'pending',
    attempts: 0,
    lastError: null,
    availableAt: createdAt,
    createdAt,
    updatedAt: createdAt,
    sentAt: null,
  };
  expect(prepareDelivery(message, createdAt)).toMatchObject({
    kind: 'ready',
    data: message.payload,
  });
  expect(prepareDelivery(message, new Date(createdAt.getTime() + 600000))).toEqual({
    kind: 'expired',
  });
});
