import { z } from 'zod';

export const OTP_EMAIL_TEMPLATES = [
  'email-verification',
  'password-reset',
  'email-change',
] as const;
export type OtpEmailTemplate = (typeof OTP_EMAIL_TEMPLATES)[number];

export const EMAIL_TEMPLATES = [...OTP_EMAIL_TEMPLATES, 'booking-ticket'] as const;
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

export const ticketScreeningSchema = z.object({
  movieTitle: z.string().trim().min(1).max(200),
  cinemaName: z.string().trim().min(1).max(150),
  roomName: z.string().trim().min(1).max(100),
  startsAt: z.iso.datetime({ offset: true }),
});
export type TicketScreening = z.infer<typeof ticketScreeningSchema>;

export const ticketItemSchema = z.object({
  seatLabel: z.string().trim().min(1).max(32),
  ticketCode: z.string().trim().min(1).max(64),
  qrPayload: z.string().trim().min(1).max(1024).optional(),
});
export type TicketItem = z.infer<typeof ticketItemSchema>;

export const bookingTicketDataSchema = z.object({
  fullName: z.string().trim().min(1).max(100).optional(),
  bookingCode: z.string().trim().min(1).max(64),
  screening: ticketScreeningSchema,
  tickets: z.array(ticketItemSchema).min(1).max(50),
});
export type BookingTicketEmailData = z.infer<typeof bookingTicketDataSchema>;

export type EmailTemplateDataMap = {
  'email-verification': z.infer<typeof emailVerificationDataSchema>;
  'password-reset': z.infer<typeof passwordResetDataSchema>;
  'email-change': z.infer<typeof emailChangeDataSchema>;
  'booking-ticket': BookingTicketEmailData;
};

export type EmailTemplateData<T extends EmailTemplate = EmailTemplate> = EmailTemplateDataMap[T];

const recipientEmailSchema = z.string().trim().pipe(z.email().max(254).toLowerCase());
const idempotencyKeySchema = z.string().trim().min(1).max(255);

const baseEmailFields = {
  to: recipientEmailSchema,
  idempotencyKey: idempotencyKeySchema,
};

/** Request body contract of `POST /api/v1/emails` between `api` and `notification`. */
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
    template: z.literal('booking-ticket'),
    data: bookingTicketDataSchema,
  }),
]);
export type SendEmailBody = z.infer<typeof sendEmailBodySchema>;

/** Response `data` contract of `POST /api/v1/emails` (`202 Accepted`). */
export const sendEmailDtoSchema = z.object({
  id: z.uuid(),
});
export type SendEmailDto = z.infer<typeof sendEmailDtoSchema>;
