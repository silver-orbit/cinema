import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EMAIL_TEMPLATES, sendEmailBodySchema, sendEmailDtoSchema } from '../src';

describe('sendEmailBodySchema', () => {
  it.each(EMAIL_TEMPLATES)('parses a valid %s payload and normalizes email', (template) => {
    const parsed = sendEmailBodySchema.parse({
      template,
      to: '  User@Cinema.Local  ',
      idempotencyKey: '  otp-req-123  ',
      data: {
        fullName: '  Nguyen Van A  ',
        code: ' 482910 ',
        expiresInMinutes: 10,
      },
    });

    expect(parsed).toEqual({
      template,
      to: 'user@cinema.local',
      idempotencyKey: 'otp-req-123',
      data: {
        fullName: 'Nguyen Van A',
        code: '482910',
        expiresInMinutes: 10,
      },
    });
  });

  it('rejects unknown templates', () => {
    const result = sendEmailBodySchema.safeParse({
      template: 'unknown-template',
      to: 'user@cinema.local',
      idempotencyKey: 'key-1',
      data: { fullName: 'An', code: '123456', expiresInMinutes: 10 },
    });

    expect(result.success).toBe(false);
  });

  it.each([
    { reason: 'missing code', data: { fullName: 'An', expiresInMinutes: 10 } },
    { reason: 'missing fullName', data: { code: '123456', expiresInMinutes: 10 } },
    { reason: 'missing expiresInMinutes', data: { fullName: 'An', code: '123456' } },
    {
      reason: 'non-positive expiresInMinutes',
      data: { fullName: 'An', code: '123456', expiresInMinutes: 0 },
    },
    {
      reason: 'non-integer expiresInMinutes',
      data: { fullName: 'An', code: '123456', expiresInMinutes: 2.5 },
    },
  ])('rejects invalid template data ($reason)', ({ data }) => {
    const result = sendEmailBodySchema.safeParse({
      template: 'email-verification',
      to: 'user@cinema.local',
      idempotencyKey: 'key-1',
      data,
    });

    expect(result.success).toBe(false);
  });

  it('rejects malformed email address or blank idempotencyKey', () => {
    expect(
      sendEmailBodySchema.safeParse({
        template: 'password-reset',
        to: 'not-an-email',
        idempotencyKey: 'key-1',
        data: { fullName: 'An', code: '123456', expiresInMinutes: 10 },
      }).success,
    ).toBe(false);

    expect(
      sendEmailBodySchema.safeParse({
        template: 'password-reset',
        to: 'user@cinema.local',
        idempotencyKey: '   ',
        data: { fullName: 'An', code: '123456', expiresInMinutes: 10 },
      }).success,
    ).toBe(false);
  });
});

describe('sendEmailDtoSchema', () => {
  it('accepts a UUID id and rejects non-UUID values', () => {
    const id = randomUUID();
    expect(sendEmailDtoSchema.parse({ id })).toEqual({ id });
    expect(sendEmailDtoSchema.safeParse({ id: 'not-a-uuid' }).success).toBe(false);
  });
});
