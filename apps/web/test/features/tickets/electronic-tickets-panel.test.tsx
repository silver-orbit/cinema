import type { BookingDetail, Ticket } from '@repo/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import QRCode from 'qrcode';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { ElectronicTicketsPanel } from '@/features/tickets';
import { setAppLanguage } from '@/i18n';

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn(),
  },
}));

const toDataUrlMock = vi.mocked(QRCode.toDataURL);

// Matches the shared #214 fixture (packages/backend/test/booking.fixture.ts):
// A1 (STANDARD, maxOccupancy 1) + D5 (COUPLE, maxOccupancy 2) => 2 tickets, 3 guests covered.
const sampleBooking: BookingDetail = {
  orderId: 'e9a25399-ca49-4b36-aebd-74aebcb21181',
  bookingCode: '7KDM3RXN8T',
  version: 3,
  status: 'paid',
  screening: {
    showtimeId: 'a20435f4-eb07-46b5-9a62-1e792a45eb3e',
    cinemaName: 'Cinema A',
    roomName: 'Room 1',
    movieTitle: 'Example Movie',
    startAt: '2026-12-21T13:00:00.000Z',
  },
  totalAmount: 230000,
  currency: 'VND',
  createdAt: '2026-12-21T12:00:00.000Z',
  paymentExpiresAt: '2026-12-21T12:07:00.000Z',
  expiresAt: '2026-12-21T12:08:00.000Z',
  paidAt: '2026-12-21T12:06:30.000Z',
  ticketsIssuedAt: '2026-12-21T12:06:31.000Z',
  availableActions: ['view_tickets', 'resend_tickets'],
  cancellation: {
    allowed: false,
    reason: 'deadline_passed',
    deadline: null,
    refundPercent: null,
    refundAmount: null,
  },
  refunds: [],
  items: [
    {
      kind: 'seat',
      seatId: '1138733c-1dd2-4750-8167-2399c0e07087',
      label: 'A1',
      unitAmount: 80000,
      lineAmount: 80000,
      quantity: 1,
      seatTypeCode: 'STANDARD',
      maxOccupancy: 1,
    },
    {
      kind: 'seat',
      seatId: '6294e99e-5174-40cf-868b-84d81ebe1b33',
      label: 'D5',
      unitAmount: 150000,
      lineAmount: 150000,
      quantity: 1,
      seatTypeCode: 'COUPLE',
      maxOccupancy: 2,
    },
  ],
  tickets: [
    {
      ticketId: '68d3804b-dbcc-4383-84b7-b383c2689e85',
      seatLabel: 'A1',
      seatTypeCode: 'STANDARD',
      maxOccupancy: 1,
      status: 'issued',
      ticketCode: 'ABCDEFGHJKLMNPQR',
      qrPayload: 'ABCDEFGHJKLMNPQR',
      issuedAt: '2026-12-21T12:06:31.000Z',
    },
    {
      ticketId: '68d3804b-dbcc-4383-84b7-b383c2689e86',
      seatLabel: 'D5',
      seatTypeCode: 'COUPLE',
      maxOccupancy: 2,
      status: 'issued',
      ticketCode: '7KDMP3RXN8TVW2HF',
      qrPayload: '7KDMP3RXN8TVW2HF',
      issuedAt: '2026-12-21T12:06:31.000Z',
    },
  ],
};

// Mirrors `email` from packages/backend/test/booking.fixture.ts for payload cross-check.
const emailFixtureTickets = [
  { seatLabel: 'A1', ticketCode: 'ABCDEFGHJKLMNPQR', qrPayload: 'ABCDEFGHJKLMNPQR' },
  { seatLabel: 'D5', ticketCode: '7KDMP3RXN8TVW2HF', qrPayload: '7KDMP3RXN8TVW2HF' },
];

beforeEach(() => {
  toDataUrlMock.mockImplementation((payload: unknown) =>
    Promise.resolve(`data:image/png;base64,QR_${String(payload)}`),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('ElectronicTicketsPanel (#233)', () => {
  it('renders a single-ticket order cleanly without multi-ticket switcher controls', async () => {
    render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={[sampleBooking.tickets[0]]}
        availableActions={['view_tickets']}
      />,
    );

    expect(screen.getByText(/1 ticket, issued/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next ticket' })).not.toBeInTheDocument();
    expect(screen.getByTestId('ticket-manual-code')).toHaveTextContent('ABCD EFGH JKLM NPQR');
    expect(await screen.findByRole('img', { name: 'Entry QR code for seat A1' })).toHaveAttribute(
      'src',
      'data:image/png;base64,QR_ABCDEFGHJKLMNPQR',
    );
  });

  it('matches QR payload, manual code, verbatim seat label, and email fixture across multi-ticket & couple seats, including keyboard arrow switching', async () => {
    render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus={sampleBooking.status}
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={sampleBooking.tickets}
        availableActions={sampleBooking.availableActions}
      />,
    );

    expect(screen.getByText(/2 tickets, 3 guests covered/)).toBeInTheDocument();
    expect(screen.getByText('Ticket 1 of 2')).toBeInTheDocument();
    expect(screen.getByTestId('ticket-manual-code')).toHaveTextContent('ABCD EFGH JKLM NPQR');

    const firstQr = await screen.findByRole('img', { name: 'Entry QR code for seat A1' });
    expect(firstQr).toHaveAttribute(
      'src',
      `data:image/png;base64,QR_${emailFixtureTickets[0].qrPayload}`,
    );
    expect(toDataUrlMock).toHaveBeenCalledWith(
      emailFixtureTickets[0].ticketCode,
      expect.any(Object),
    );

    // Switch to couple seat D5 via keyboard ArrowRight on the switcher group
    const seatGroup = screen.getByRole('group', { name: 'Select ticket by seat' });
    fireEvent.keyDown(seatGroup, { key: 'ArrowRight' });

    expect(screen.getByText('Ticket 2 of 2')).toBeInTheDocument();
    expect(screen.getByText(/Covers 2 guests/)).toBeInTheDocument();
    expect(screen.getByTestId('ticket-manual-code')).toHaveTextContent('7KDM P3RX N8TV W2HF');

    const secondQr = await screen.findByRole('img', { name: 'Entry QR code for seat D5' });
    expect(secondQr).toHaveAttribute(
      'src',
      `data:image/png;base64,QR_${emailFixtureTickets[1].qrPayload}`,
    );
    expect(toDataUrlMock).toHaveBeenCalledWith(
      emailFixtureTickets[1].ticketCode,
      expect.any(Object),
    );

    // ArrowLeft switches back to seat A1
    fireEvent.keyDown(seatGroup, { key: 'ArrowLeft' });
    expect(screen.getByText('Ticket 1 of 2')).toBeInTheDocument();
  });

  it('supports up to 8 tickets per order and handles very long movie titles cleanly', async () => {
    const eightTickets: Ticket[] = Array.from({ length: 8 }, (_, index) => {
      const code = `ABCDEFGHJKLMNPQ${index + 2}`.slice(0, 16);
      return {
        ticketId: `68d3804b-dbcc-4383-84b7-b383c2689e8${index}`,
        seatLabel: `A${index + 1}`,
        seatTypeCode: 'STANDARD',
        maxOccupancy: 1,
        status: 'issued',
        ticketCode: code,
        qrPayload: code,
        issuedAt: '2026-12-21T12:06:31.000Z',
      };
    });

    const longTitle =
      'The Extraordinarily Long Cinematic Odyssey of the Multiverse Chronicles: Director Cut Extended Edition (Part IV)';

    render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={{ ...sampleBooking.screening, movieTitle: longTitle }}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={eightTickets}
        availableActions={['view_tickets']}
      />,
    );

    expect(screen.getByText(longTitle)).toBeInTheDocument();
    expect(screen.getByText('Ticket 1 of 8')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Seat A8/ }));
    expect(screen.getByText('Ticket 8 of 8')).toBeInTheDocument();
    expect(
      await screen.findByRole('img', { name: 'Entry QR code for seat A8' }),
    ).toBeInTheDocument();
  });

  it('falls back cleanly to manual code when QR rendering fails', async () => {
    toDataUrlMock.mockRejectedValueOnce(new Error('canvas unavailable'));

    render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={[sampleBooking.tickets[0]]}
        availableActions={['view_tickets']}
      />,
    );

    expect(await screen.findByText('QR image unavailable')).toBeInTheDocument();
    expect(screen.getByTestId('ticket-manual-code')).toHaveTextContent('ABCD EFGH JKLM NPQR');
  });

  it('hides QR and manual code for checked_in and cancelled tickets', () => {
    const usedAndCancelled: Ticket[] = [
      {
        ...sampleBooking.tickets[0],
        status: 'checked_in',
        ticketCode: null,
        qrPayload: null,
      },
      {
        ...sampleBooking.tickets[1],
        status: 'cancelled',
        ticketCode: null,
        qrPayload: null,
      },
    ];

    render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={usedAndCancelled}
        availableActions={['view_tickets']}
      />,
    );

    expect(screen.getByText('Ticket already used')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ticket-manual-code')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Seat D5/ }));
    expect(screen.getByText('Ticket cancelled')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByTestId('ticket-manual-code')).not.toBeInTheDocument();
  });

  it('renders loading, error with retry, preparing, missing data, and unpaid states without synthesizing codes from bookingCode', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={null}
        tickets={[]}
        availableActions={[]}
        isLoading
      />,
    );
    expect(screen.getByLabelText('Loading electronic tickets')).toBeInTheDocument();

    // Error state with retry
    rerender(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={null}
        tickets={[]}
        availableActions={[]}
        error={new ApiError(0, 'NETWORK_ERROR', 'Offline')}
        onRetry={onRetry}
      />,
    );
    expect(screen.getByText('Could not load electronic tickets')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    // Preparing state (ticketsIssuedAt: null)
    const onRefresh = vi.fn();
    rerender(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={null}
        tickets={[]}
        availableActions={[]}
        onRefresh={onRefresh}
      />,
    );
    expect(screen.getByText('Preparing your electronic tickets')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check for tickets' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);

    // Missing ticket payload despite ticketsIssuedAt set
    rerender(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={[]}
        availableActions={['view_tickets']}
      />,
    );
    expect(screen.getByText('No ticket details available')).toBeInTheDocument();

    // Unpaid / expired order never synthesizes codes from bookingCode
    rerender(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="expired"
        screening={sampleBooking.screening}
        ticketsIssuedAt={null}
        tickets={[]}
        availableActions={[]}
      />,
    );
    expect(screen.getByText('Booking expired')).toBeInTheDocument();
    expect(toDataUrlMock).not.toHaveBeenCalled();
  });

  it('refuses to render QR codes when view_tickets is omitted from availableActions', () => {
    render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={sampleBooking.tickets}
        availableActions={[]}
      />,
    );

    expect(screen.getByText('Ticket codes are not available to view')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(toDataUrlMock).not.toHaveBeenCalled();
  });

  it('prevents double-submit, reuses Idempotency-Key across timeout retry, mints a new UUID after 202, and never allows a destination email input', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let rejectFirst!: (err: unknown) => void;
    const sentKeys: string[] = [];

    const onResend = vi
      .fn()
      .mockImplementationOnce((key: string) => {
        sentKeys.push(key);
        return new Promise((_resolve, reject) => {
          rejectFirst = reject;
        });
      })
      .mockImplementationOnce((key: string) => {
        sentKeys.push(key);
        return Promise.resolve({ requestId: '11111111-1111-4111-8111-111111111111' });
      })
      .mockImplementationOnce((key: string) => {
        sentKeys.push(key);
        return Promise.resolve({ requestId: '22222222-2222-4222-8222-222222222222' });
      });

    render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={[sampleBooking.tickets[0]]}
        availableActions={['view_tickets', 'resend_tickets']}
        onResendTickets={onResend}
      />,
    );

    // Never renders an email input field
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

    // Rapid double-click while in flight only fires once
    const resendBtn = screen.getByRole('button', { name: 'Resend tickets' });
    fireEvent.click(resendBtn);
    fireEvent.click(resendBtn);
    expect(sentKeys).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Sending request...' })).toBeDisabled();

    // First attempt times out
    await act(async () => {
      rejectFirst(new ApiError(408, 'TIMEOUT', 'Request timed out'));
    });
    expect(await screen.findByText(/resend request timed out/i)).toBeInTheDocument();

    // Retry reuses the EXACT SAME Idempotency-Key
    fireEvent.click(screen.getByRole('button', { name: 'Retry resend tickets' }));
    expect(await screen.findByText(/Ticket resend request accepted/)).toBeInTheDocument();
    expect(sentKeys).toHaveLength(2);
    expect(sentKeys[1]).toBe(sentKeys[0]);
    expect(screen.queryByText(/delivered to your inbox/i)).not.toBeInTheDocument();

    // After 60s cooldown, next user-initiated resend uses a brand-new UUID
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Resend tickets' }));
    await waitFor(() => expect(sentKeys).toHaveLength(3));
    expect(sentKeys[2]).not.toBe(sentKeys[0]);
  });

  it('respects 429 Retry-After, triggers onSessionExpired on 401/403, and clears old codes when switching orders', async () => {
    const onSessionExpired = vi.fn();
    const onResend = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(429, 'TOO_MANY_REQUESTS', 'Slow down', [], undefined, 45))
      .mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED', 'Expired'));

    const { rerender } = render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={sampleBooking.tickets}
        availableActions={['view_tickets', 'resend_tickets']}
        onResendTickets={onResend}
        onSessionExpired={onSessionExpired}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next ticket' }));
    expect(screen.getByTestId('ticket-manual-code')).toHaveTextContent('7KDM P3RX N8TV W2HF');

    fireEvent.click(screen.getByRole('button', { name: 'Resend tickets' }));
    expect(await screen.findByText(/Try again in 45 seconds/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Resend tickets \(45s\)/ })).toBeDisabled();

    // Switching order immediately clears old code, seat selection, and 429 cooldown
    rerender(
      <ElectronicTicketsPanel
        orderId="22222222-2222-4222-8222-222222222222"
        bookingCode="9XYZ4ABC2D"
        orderStatus="paid"
        screening={{ ...sampleBooking.screening, movieTitle: 'Another Film' }}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={[
          {
            ticketId: '99999999-9999-4999-8999-999999999999',
            seatLabel: 'B2',
            seatTypeCode: 'STANDARD',
            maxOccupancy: 1,
            status: 'issued',
            ticketCode: 'ZZZZYYYYXXXXWWWW',
            qrPayload: 'ZZZZYYYYXXXXWWWW',
            issuedAt: '2026-12-21T12:06:31.000Z',
          },
        ]}
        availableActions={['view_tickets', 'resend_tickets']}
        onResendTickets={onResend}
        onSessionExpired={onSessionExpired}
      />,
    );

    expect(screen.queryByText('7KDM P3RX N8TV W2HF')).not.toBeInTheDocument();
    expect(screen.getByTestId('ticket-manual-code')).toHaveTextContent('ZZZZ YYYY XXXX WWWW');

    fireEvent.click(screen.getByRole('button', { name: 'Resend tickets' }));
    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  });

  it('omits the resend control when resend_tickets is not in availableActions', () => {
    render(
      <ElectronicTicketsPanel
        orderId={sampleBooking.orderId}
        bookingCode={sampleBooking.bookingCode}
        orderStatus="paid"
        screening={sampleBooking.screening}
        ticketsIssuedAt={sampleBooking.ticketsIssuedAt}
        tickets={[sampleBooking.tickets[0]]}
        availableActions={['view_tickets']}
        onResendTickets={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /Resend tickets/i })).not.toBeInTheDocument();
  });
});

it('shows tickets in Vietnamese', async () => {
  await setAppLanguage('vi');
  toDataUrlMock.mockImplementation(() => Promise.resolve('data:image/png;base64,qr'));
  render(
    <ElectronicTicketsPanel
      {...sampleBooking}
      orderStatus={sampleBooking.status}
      onResendTickets={vi.fn()}
    />,
  );

  expect(await screen.findByAltText('Mã QR vào rạp cho ghế A1')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Vé điện tử' })).toBeInTheDocument();
  expect(screen.getByText(/^2 vé cho 3 khách, xuất lúc/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Gửi lại vé' })).toBeInTheDocument();
});
