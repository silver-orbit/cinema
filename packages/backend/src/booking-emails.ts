import {
  MAX_TICKETS_PER_ORDER,
  bookingLookupSchema,
  ticketCodeSchema,
  verifyBookingLookupSchema,
} from '@repo/contracts';
import { z } from 'zod';

// Register these templates in the live email union only alongside their renderers.
export const BOOKING_EMAIL_TEMPLATES = ['booking-ticket', 'booking-lookup-otp'] as const;
export const bookingTicketEmailSchema = z.strictObject({
  bookingCode: bookingLookupSchema.shape.bookingCode.unwrap(),
  screening: z.strictObject({
    movieTitle: z.string().min(1),
    cinemaName: z.string().min(1),
    roomName: z.string().min(1),
    startsAt: z.iso.datetime({ offset: true }),
  }),
  tickets: z
    .array(
      z
        .strictObject({
          seatLabel: z.string().min(1),
          ticketCode: ticketCodeSchema,
          qrPayload: ticketCodeSchema.optional(),
        })
        .refine((t) => t.qrPayload === undefined || t.qrPayload === t.ticketCode, {
          path: ['qrPayload'],
        }),
    )
    .min(1)
    .max(MAX_TICKETS_PER_ORDER)
    .refine((items) => new Set(items.map((t) => t.seatLabel)).size === items.length)
    .refine((items) => new Set(items.map((t) => t.ticketCode)).size === items.length),
});
export const bookingLookupOtpEmailSchema = z.strictObject({
  code: verifyBookingLookupSchema.shape.code,
  expiresInMinutes: z.int().positive().max(10),
});
export type BookingTicketEmail = z.infer<typeof bookingTicketEmailSchema>;
export type BookingLookupOtpEmail = z.infer<typeof bookingLookupOtpEmailSchema>;
