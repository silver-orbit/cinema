import { createLogger } from '@repo/backend';
import { describe, expect, it } from 'vitest';
import { SERVICE_NAME } from '@/config';
import { EmailsService } from '@/services/emails.service';
import {
  EXPIRED_EMAIL_REASON,
  MAX_SEND_ATTEMPTS,
  RETRY_BACKOFF_MINUTES,
} from '@/services/emails.policy';
import { createFakeEmailsRepository } from '../fakes/emails.repository';
import { createFakeMailer } from '../fakes/mailer';

const silentLogger = createLogger({ NODE_ENV: 'test', LOG_LEVEL: 'silent' }, SERVICE_NAME);

describe('EmailsService', () => {
  it('stores outbox message, sends immediately, logs delivery, and strips OTP code from payload', async () => {
    let clock = new Date('2026-12-08T10:00:00.000Z');
    const repository = createFakeEmailsRepository();
    const mailer = createFakeMailer();
    const service = new EmailsService(repository, mailer, silentLogger, () => clock);

    const result = await service.send({
      template: 'email-verification',
      to: 'an@cinema.local',
      idempotencyKey: 'verify-user-1',
      data: { fullName: 'Nguyen An', code: '654321', expiresInMinutes: 10 },
    });

    expect(result.id).toBe(repository.messages[0]?.id);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({
      to: 'an@cinema.local',
      subject: 'Verify your Cinema email address',
    });
    expect(mailer.sent[0]?.text).toContain('654321');

    expect(repository.messages[0]).toMatchObject({
      status: 'sent',
      attempts: 0,
      lastError: null,
      sentAt: clock,
      payload: { fullName: 'Nguyen An', expiresInMinutes: 10 },
    });
    expect(repository.messages[0]?.payload).not.toHaveProperty('code');

    expect(repository.logs).toEqual([
      expect.objectContaining({
        messageId: result.id,
        template: 'email-verification',
        toEmail: 'an@cinema.local',
        status: 'sent',
        providerMessageId: '<fake-msg-1@cinema.local>',
        error: null,
      }),
    ]);

    clock = new Date('2026-12-08T10:05:00.000Z');
    expect(await service.retryDue()).toBe(0);
  });

  it('returns the existing message id and does not resend on duplicate idempotencyKey', async () => {
    const repository = createFakeEmailsRepository();
    const mailer = createFakeMailer();
    const service = new EmailsService(repository, mailer, silentLogger);

    const first = await service.send({
      template: 'password-reset',
      to: 'an@cinema.local',
      idempotencyKey: 'reset-key-1',
      data: { fullName: 'Nguyen An', code: '111222', expiresInMinutes: 10 },
    });
    const duplicate = await service.send({
      template: 'password-reset',
      to: 'an@cinema.local',
      idempotencyKey: 'reset-key-1',
      data: { fullName: 'Nguyen An', code: '999888', expiresInMinutes: 10 },
    });

    expect(duplicate.id).toBe(first.id);
    expect(mailer.sent).toHaveLength(1);
    expect(repository.messages).toHaveLength(1);
    expect(repository.logs).toHaveLength(1);
  });

  it('creates one send job and returns the same id for concurrent requests with one idempotencyKey', async () => {
    const repository = createFakeEmailsRepository();
    const mailer = createFakeMailer();
    const service = new EmailsService(repository, mailer, silentLogger);
    const input = {
      template: 'email-verification' as const,
      to: 'an@cinema.local',
      idempotencyKey: 'verify-concurrent',
      data: { fullName: 'Nguyen An', code: '246810', expiresInMinutes: 10 },
    };

    const results = await Promise.all([
      service.send(input),
      service.send(input),
      service.send(input),
    ]);

    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    expect(repository.messages).toHaveLength(1);
    expect(mailer.sent).toHaveLength(1);
  });

  it('increments attempts with backoff on SMTP error and succeeds when retryDue runs later', async () => {
    let clock = new Date('2026-12-08T10:00:00.000Z');
    const repository = createFakeEmailsRepository();
    const mailer = createFakeMailer();
    mailer.failNext(new Error('SMTP connection refused'));
    const service = new EmailsService(repository, mailer, silentLogger, () => clock);

    const { id } = await service.send({
      template: 'email-change',
      to: 'new@cinema.local',
      idempotencyKey: 'change-email-1',
      data: { fullName: 'Nguyen An', code: '777888', expiresInMinutes: 10 },
    });

    const firstRetryAt = new Date(clock.getTime() + RETRY_BACKOFF_MINUTES[0] * 60 * 1000);
    expect(repository.messages[0]).toMatchObject({
      id,
      status: 'pending',
      attempts: 1,
      lastError: 'smtp',
      availableAt: firstRetryAt,
      // Code stays intact while pending so retryDue can render the email.
      payload: { fullName: 'Nguyen An', code: '777888', expiresInMinutes: 10 },
    });
    expect(repository.logs).toHaveLength(0);

    // Before backoff elapses, nothing is claimed.
    clock = new Date(firstRetryAt.getTime() - 1);
    expect(await service.retryDue()).toBe(0);
    expect(mailer.sent).toHaveLength(0);

    // At backoff deadline, retryDue claims and sends the email, then strips `code`.
    clock = firstRetryAt;
    expect(await service.retryDue()).toBe(1);
    expect(mailer.sent).toHaveLength(1);
    expect(repository.messages[0]).toMatchObject({
      id,
      status: 'sent',
      attempts: 1,
      lastError: null,
      sentAt: firstRetryAt,
      payload: { fullName: 'Nguyen An', expiresInMinutes: 10 },
    });
    expect(repository.messages[0]?.payload).not.toHaveProperty('code');
    expect(repository.logs).toHaveLength(1);
  });

  it('marks message failed, strips OTP code, and writes failed email_log after exhausting retries', async () => {
    let clock = new Date('2026-12-08T10:00:00.000Z');
    const repository = createFakeEmailsRepository();
    const mailer = createFakeMailer();
    mailer.failAlways(new Error('550 mailbox unavailable'));
    const service = new EmailsService(repository, mailer, silentLogger, () => clock);

    const { id } = await service.send({
      template: 'email-verification',
      to: 'broken@cinema.local',
      idempotencyKey: 'perm-fail-1',
      data: { fullName: 'Broken User', code: '333444', expiresInMinutes: 120 },
    });

    for (const delayMinutes of RETRY_BACKOFF_MINUTES) {
      expect(repository.messages[0]?.status).toBe('pending');
      clock = new Date(clock.getTime() + delayMinutes * 60 * 1000);
      expect(await service.retryDue()).toBe(1);
    }

    expect(repository.messages[0]).toMatchObject({
      id,
      status: 'failed',
      attempts: MAX_SEND_ATTEMPTS,
      lastError: 'smtp',
      payload: { fullName: 'Broken User', expiresInMinutes: 120 },
    });
    expect(repository.messages[0]?.payload).not.toHaveProperty('code');
    expect(repository.logs).toEqual([
      expect.objectContaining({
        messageId: id,
        template: 'email-verification',
        toEmail: 'broken@cinema.local',
        status: 'failed',
        providerMessageId: null,
        error: 'smtp',
      }),
    ]);
  });

  it('marks message failed with reason expired and skips SMTP send when OTP expires before retry', async () => {
    let clock = new Date('2026-12-08T10:00:00.000Z');
    const repository = createFakeEmailsRepository();
    const mailer = createFakeMailer();
    mailer.failAlways(new Error('SMTP timeout'));
    const service = new EmailsService(repository, mailer, silentLogger, () => clock);

    const { id } = await service.send({
      template: 'password-reset',
      to: 'late@cinema.local',
      idempotencyKey: 'expired-retry-1',
      data: { fullName: 'Late User', code: '555666', expiresInMinutes: 10 },
    });

    // Retries at +1m and +6m still fall within the 10-minute OTP window and fail via SMTP.
    clock = new Date(clock.getTime() + RETRY_BACKOFF_MINUTES[0] * 60 * 1000);
    expect(await service.retryDue()).toBe(1);
    clock = new Date(clock.getTime() + RETRY_BACKOFF_MINUTES[1] * 60 * 1000);
    expect(await service.retryDue()).toBe(1);
    expect(repository.messages[0]).toMatchObject({
      id,
      status: 'pending',
      attempts: 3,
      lastError: 'smtp',
    });

    // Next retry falls at +21m (1 + 5 + 15), past createdAt + 10m. Even after SMTP recovers, it must not send.
    mailer.failAlways(null);
    clock = new Date(clock.getTime() + RETRY_BACKOFF_MINUTES[2] * 60 * 1000);
    expect(await service.retryDue()).toBe(1);

    expect(mailer.sent).toHaveLength(0);
    expect(repository.messages[0]).toMatchObject({
      id,
      status: 'failed',
      attempts: 3,
      lastError: EXPIRED_EMAIL_REASON,
      payload: { fullName: 'Late User', expiresInMinutes: 10 },
    });
    expect(repository.messages[0]?.payload).not.toHaveProperty('code');
    expect(repository.logs).toEqual([
      expect.objectContaining({
        messageId: id,
        template: 'password-reset',
        toEmail: 'late@cinema.local',
        status: 'failed',
        providerMessageId: null,
        error: EXPIRED_EMAIL_REASON,
      }),
    ]);
  });

  it('sends booking-ticket emails with inline QR attachments and redacts ticket credentials', async () => {
    const clock = new Date('2026-12-08T10:00:00.000Z');
    const repository = createFakeEmailsRepository();
    const mailer = createFakeMailer();
    const service = new EmailsService(repository, mailer, silentLogger, () => clock);

    const result = await service.send({
      template: 'booking-ticket',
      to: 'guest@cinema.local',
      idempotencyKey: 'booking-ticket-1',
      data: {
        fullName: 'Le Van B',
        bookingCode: 'BK-SVC-01',
        screening: {
          movieTitle: 'Inception',
          cinemaName: 'Cinema Q3',
          roomName: 'Room 2',
          startsAt: '2026-12-25T13:00:00.000Z',
        },
        tickets: [
          { seatLabel: 'D05', ticketCode: 'TCK-D05', qrPayload: 'QR-D05' },
          { seatLabel: 'D06', ticketCode: 'TCK-D06', qrPayload: 'QR-D06' },
        ],
      },
    });

    expect(result.id).toBe(repository.messages[0]?.id);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.subject).toBe('Your Cinema e-tickets (BK-SVC-01)');
    expect(mailer.sent[0]?.attachments).toHaveLength(2);
    expect(repository.messages[0]?.payload).toEqual({
      fullName: 'Le Van B',
      bookingCode: 'BK-SVC-01',
      screening: {
        movieTitle: 'Inception',
        cinemaName: 'Cinema Q3',
        roomName: 'Room 2',
        startsAt: '2026-12-25T13:00:00.000Z',
      },
      tickets: [{ seatLabel: 'D05' }, { seatLabel: 'D06' }],
    });
  });
});

it.each(['invalid_payload', 'render', 'mark_sent'] as const)(
  'keeps retry behavior on %s failure',
  async (stage) => {
    const now = new Date();
    const repository = createFakeEmailsRepository();
    const mailer = createFakeMailer();
    const service = new EmailsService(repository, mailer, silentLogger, () => now);
    const { message } = await repository.createOrFind({
      type: 'email-change',
      idempotencyKey: 'test',
      recipient: 'test@example.com',
      payload: { code: '012345', fullName: 'Guest', expiresInMinutes: 10 },
      availableAt: now,
      createdAt: now,
    });
    if (stage === 'invalid_payload') delete repository.messages[0]!.payload.code;
    if (stage === 'render') Object.assign(repository.messages[0]!, { type: 'legacy-template' });
    if (stage === 'mark_sent')
      repository.markSent = async () => {
        throw new Error('Database failure after SMTP');
      };
    expect(await service.retryDue()).toBe(1);
    expect(repository.messages[0]).toMatchObject({
      id: message.id,
      status: 'pending',
      attempts: 1,
      lastError: stage,
    });
    expect(mailer.sent).toHaveLength(stage === 'mark_sent' ? 1 : 0);
    expect(repository.logs).toHaveLength(0);
  },
);
