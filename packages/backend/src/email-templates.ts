import { z } from 'zod';
import {
  bookingLookupOtpEmailSchema,
  bookingTicketEmailSchema,
  type BookingTicketEmail,
} from './booking-emails';

export const OTP_EMAIL_TEMPLATES = [
  'email-verification',
  'password-reset',
  'email-change',
] as const;
export type OtpEmailTemplate = (typeof OTP_EMAIL_TEMPLATES)[number];

export const EMAIL_TEMPLATES = [
  ...OTP_EMAIL_TEMPLATES,
  'booking-lookup-otp',
  'booking-ticket',
] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export const otpTemplateDataSchema = z.object({
  fullName: z.string().trim().min(1).max(100),
  code: z.string().trim().min(1).max(32),
  expiresInMinutes: z.int().positive().max(1440),
});
export type OtpEmailData = z.infer<typeof otpTemplateDataSchema>;

export const emailVerificationDataSchema = otpTemplateDataSchema;
export const passwordResetDataSchema = otpTemplateDataSchema;
export const emailChangeDataSchema = otpTemplateDataSchema;

export type EmailTemplateDataMap = {
  'email-verification': z.infer<typeof emailVerificationDataSchema>;
  'password-reset': z.infer<typeof passwordResetDataSchema>;
  'email-change': z.infer<typeof emailChangeDataSchema>;
  'booking-lookup-otp': z.infer<typeof bookingLookupOtpEmailSchema>;
  'booking-ticket': BookingTicketEmail;
};

export type EmailTemplateData<T extends EmailTemplate = EmailTemplate> = EmailTemplateDataMap[T];

const recipientEmailSchema = z.string().trim().pipe(z.email().max(254).toLowerCase());
const idempotencyKeySchema = z.string().trim().min(1).max(255);

const baseEmailFields = {
  to: recipientEmailSchema,
  idempotencyKey: idempotencyKeySchema,
};

/** Request body contract of `POST /api/v1/internal/emails` between `api` and `notification`. */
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
  z.object({
    ...baseEmailFields,
    template: z.literal('booking-lookup-otp'),
    data: bookingLookupOtpEmailSchema,
  }),
  z.object({
    ...baseEmailFields,
    template: z.literal('booking-ticket'),
    data: bookingTicketEmailSchema,
  }),
]);
export type SendEmailBody = z.infer<typeof sendEmailBodySchema>;

/** Response `data` contract of `POST /api/v1/internal/emails` (`202 Accepted`). */
export const sendEmailDtoSchema = z.object({
  id: z.uuid(),
});
export type SendEmailDto = z.infer<typeof sendEmailDtoSchema>;
