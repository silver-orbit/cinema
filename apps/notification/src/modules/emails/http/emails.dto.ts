import { successResponseSchema } from '@repo/contracts';
import { z } from 'zod';
import type { SendEmailResult } from '../services/emails.service';

const recipientEmailSchema = z.string().trim().pipe(z.email().max(254).toLowerCase());

const idempotencyKeySchema = z.string().trim().min(1).max(255);

export const otpTemplateDataSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  code: z.string().trim().min(1).max(32),
  expiresInMinutes: z.int().positive().max(1440),
});

export const emailVerificationDataSchema = otpTemplateDataSchema;
export const passwordResetDataSchema = otpTemplateDataSchema;
export const emailChangeDataSchema = otpTemplateDataSchema;

const baseEmailFields = {
  to: recipientEmailSchema,
  idempotencyKey: idempotencyKeySchema,
};

export const sendEmailBodySchema = z.discriminatedUnion('template', [
  z.object({
    ...baseEmailFields,
    template: z.literal('email-verification'),
    data: emailVerificationDataSchema,
  }),
  z.object({
    ...baseEmailFields,
    template: z.literal('password-reset'),
    data: passwordResetDataSchema,
  }),
  z.object({
    ...baseEmailFields,
    template: z.literal('email-change'),
    data: emailChangeDataSchema,
  }),
]);
export type SendEmailBody = z.infer<typeof sendEmailBodySchema>;

export const sendEmailDtoSchema = z.object({
  id: z.uuid(),
});
export type SendEmailDto = z.infer<typeof sendEmailDtoSchema>;

export const sendEmailResponseSchema = successResponseSchema(sendEmailDtoSchema);
export type SendEmailResponse = z.infer<typeof sendEmailResponseSchema>;

export function toSendEmailDto(result: SendEmailResult): SendEmailDto {
  return { id: result.id };
}
