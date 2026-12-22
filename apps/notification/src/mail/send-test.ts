// Sends all email templates for local verification in Mailpit at http://localhost:8025.
// Usage: npm run mail:test -w apps/notification -- [recipient]
import {
  bookingTicketEmailSchema,
  OTP_EMAIL_TEMPLATES,
  type BookingTicketEmail,
} from '@repo/backend';
import { loadEnv } from '@/config';
import { renderEmailTemplate } from '@/services/emails.templates';
import { createMailer } from './mailer';

const to = process.argv[2] ?? 'test@cinema.local';
const mailer = createMailer(loadEnv());

for (const [index, template] of OTP_EMAIL_TEMPLATES.entries()) {
  const code = String((index + 1) * 111111);
  const rendered = renderEmailTemplate(
    template,
    { fullName: 'Nguyen Van A', code, expiresInMinutes: 10 },
    to,
  );
  const { messageId } = await mailer.send({ to, ...rendered });
  console.log(`Sent ${template} email to ${to} (${messageId})`);
}

const lookup = renderEmailTemplate(
  'booking-lookup-otp',
  { code: '123456', expiresInMinutes: 10 },
  to,
);
await mailer.send({ to, ...lookup });

const sampleTicketFixture: BookingTicketEmail = bookingTicketEmailSchema.parse({
  bookingCode: 'BK26DEC25A',
  screening: {
    movieTitle: 'Dune: Part Two (IMAX)',
    cinemaName: 'Cinema District 1',
    roomName: 'IMAX Hall 1',
    startsAt: '2026-12-25T12:30:00.000Z',
  },
  tickets: [
    {
      seatLabel: 'E08',
      ticketCode: 'TCK26DEC25SEATE8',
      qrPayload: 'TCK26DEC25SEATE8',
    },
    {
      seatLabel: 'H12-H13',
      ticketCode: 'TCK26DEC25H23CPL',
      qrPayload: 'TCK26DEC25H23CPL',
    },
  ],
});

const ticketEmail = renderEmailTemplate('booking-ticket', sampleTicketFixture, to);
const { messageId } = await mailer.send({ to, ...ticketEmail });
console.log(`Sent booking-ticket email to ${to} (${messageId})`);
