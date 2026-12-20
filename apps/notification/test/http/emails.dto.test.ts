import { randomUUID } from 'node:crypto';
import { SuccessResponse } from '@repo/contracts';
import { describe, expect, it } from 'vitest';
import { sendEmailResponseSchema, toSendEmailDto } from '@/http/emails.dto';

describe('emails DTO response helpers', () => {
  it('maps SendEmailResult to SendEmailDto and validates the success envelope', () => {
    const id = randomUUID();
    const envelope = SuccessResponse.of(toSendEmailDto({ id }));

    expect(sendEmailResponseSchema.parse(envelope)).toMatchObject({
      success: true,
      data: { id },
    });
  });
});
