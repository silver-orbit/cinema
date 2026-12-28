import type { BookingDetail } from '@repo/contracts';
import type { BookingTicketEmail, PaymentEvent } from '../src';

export const event: PaymentEvent = {
  eventId: '643682a3-ec53-45bd-9e50-60254a98bc41',
  paymentId: 'fc34aeab-c748-4488-9f30-9c138fa232c6',
  orderId: 'e9a25399-ca49-4b36-aebd-74aebcb21181',
  status: 'succeeded',
  amount: 230000,
  currency: 'VND',
  occurredAt: '2026-12-21T12:06:30.000Z',
};
export const timestamp = '1797854791';
export const signature = '7b6cc0dee086cd3d9dd6ecee846c5d391fcd6da296e51610063adae350293c85';
const screening = {
  showtimeId: 'a20435f4-eb07-46b5-9a62-1e792a45eb3e',
  cinemaName: 'Cinema A',
  roomName: 'Room 1',
  movieTitle: 'Example Movie',
  startAt: '2026-12-21T13:00:00.000Z',
};
const issuedAt = '2026-12-21T12:06:31.000Z';
const seats = [
  {
    seatId: '1138733c-1dd2-4750-8167-2399c0e07087',
    label: 'A1',
    unitAmount: 80000,
    seatTypeCode: 'STANDARD',
    maxOccupancy: 1,
  },
  {
    seatId: '6294e99e-5174-40cf-868b-84d81ebe1b33',
    label: 'D5',
    unitAmount: 150000,
    seatTypeCode: 'COUPLE',
    maxOccupancy: 2,
  },
];
const tickets = [
  {
    ticketId: '68d3804b-dbcc-4383-84b7-b383c2689e85',
    seat: seats[0],
    ticketCode: 'ABCDEFGHJKLMNPQR',
  },
  {
    ticketId: '68d3804b-dbcc-4383-84b7-b383c2689e86',
    seat: seats[1],
    ticketCode: '7KDMP3RXN8TVW2HF',
  },
].map(({ ticketId, seat, ticketCode }) => ({
  ticketId,
  seatLabel: seat.label,
  seatTypeCode: seat.seatTypeCode,
  maxOccupancy: seat.maxOccupancy,
  ticketCode,
  qrPayload: ticketCode,
  issuedAt,
  status: 'issued' as const,
}));

export const booking: BookingDetail = {
  orderId: event.orderId,
  bookingCode: '7KDM3RXN8T',
  version: 3,
  status: 'paid',
  screening,
  totalAmount: event.amount,
  currency: 'VND',
  createdAt: '2026-12-21T12:00:00.000Z',
  paymentExpiresAt: '2026-12-21T12:07:00.000Z',
  expiresAt: '2026-12-21T12:08:00.000Z',
  paidAt: event.occurredAt,
  ticketsIssuedAt: issuedAt,
  availableActions: ['view_tickets', 'resend_tickets'],
  cancellation: {
    allowed: false,
    reason: 'deadline_passed',
    deadline: new Date(Date.parse(screening.startAt) - 24 * 3_600_000).toISOString(),
    refundPercent: null,
    refundAmount: null,
  },
  refunds: [],
  items: seats.map((seat) => ({ ...seat, kind: 'seat', quantity: 1, lineAmount: seat.unitAmount })),
  tickets,
};

export const email: BookingTicketEmail = {
  bookingCode: booking.bookingCode,
  screening: {
    cinemaName: screening.cinemaName,
    roomName: screening.roomName,
    movieTitle: screening.movieTitle,
    startsAt: screening.startAt,
  },
  tickets: tickets.map(({ seatLabel, ticketCode, qrPayload }) => ({
    seatLabel,
    ticketCode,
    qrPayload,
  })),
};

// Separate from the signed legacy event above. Checkout closes at 19:07 local time.
export const standardPayment = {
  orderId: '0a0823ae-9c71-45bb-87b5-0118a313ca3c',
  amount: 280000,
  expiresAt: '2026-12-21T12:07:00.000Z',
  providerExpiresAt: '2026-12-21T12:08:00.000Z',
};
export const standardBooking: BookingDetail = {
  ...booking,
  orderId: standardPayment.orderId,
  bookingCode: '6KDM3RXN8T',
  version: 2,
  status: 'pending_payment',
  totalAmount: standardPayment.amount,
  paymentExpiresAt: standardPayment.expiresAt,
  expiresAt: '2026-12-21T12:09:00.000Z',
  paidAt: null,
  ticketsIssuedAt: null,
  availableActions: [],
  cancellation: { ...booking.cancellation, reason: 'not_paid' },
  tickets: [],
  items: [
    ...booking.items,
    {
      kind: 'concession',
      concessionId: '8eb1ad28-3801-460e-ab11-b298f1232241',
      label: 'Water',
      quantity: 2,
      unitAmount: 25000,
      lineAmount: 50000,
    },
  ],
};
