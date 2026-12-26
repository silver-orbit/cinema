import type { CancellationBlock } from '@repo/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookingDetailResponseDataCancellation } from '@/api/generated/model';
import { OrderCancellationPanel } from '@/features/bookings';
import { renderWithProviders } from '../../render';

const ORDER_ID = '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21';

const ALLOWED_CANCELLATION: BookingDetailResponseDataCancellation = {
  allowed: true,
  reason: null,
  deadline: '2026-12-25T13:00:00.000Z',
  refundPercent: 80,
  refundAmount: 184000,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function fillAndAdvanceToReview() {
  fireEvent.click(screen.getByRole('button', { name: 'Cancel booking & request refund' }));
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Bank or wallet' }), {
    key: 'ArrowDown',
  });
  fireEvent.click(await screen.findByRole('option', { name: 'Vietcombank' }));
  fireEvent.change(screen.getByLabelText('Account number'), {
    target: { value: '0123 456 789' },
  });
  fireEvent.change(screen.getByLabelText('Account holder name'), {
    target: { value: 'nguyen van an' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Review details' }));
  await screen.findByText('Review receiving account');
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('OrderCancellationPanel (#283)', () => {
  it.each<[CancellationBlock, RegExp]>([
    ['not_paid', /Only paid bookings can be cancelled/],
    ['deadline_passed', /cancellation deadline has passed/],
    ['concessions_collected', /concessions have already been collected/],
    ['ticket_checked_in', /ticket has already been checked in/],
    ['amount_too_small', /calculated refund amount is 0 VND/],
  ])('renders a dedicated explanation for block reason "%s"', (reason, pattern) => {
    renderWithProviders(
      <OrderCancellationPanel
        orderId={ORDER_ID}
        orderStatus="paid"
        version={3}
        cancellation={{
          allowed: false,
          reason,
          deadline: reason === 'deadline_passed' ? '2026-12-24T13:00:00.000Z' : null,
          refundPercent: null,
          refundAmount: null,
        }}
        onOrderUpdated={vi.fn()}
      />,
    );

    expect(screen.getByText('Cancellation not available')).toBeInTheDocument();
    expect(screen.getByText(pattern)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Cancel booking & request refund' }),
    ).not.toBeInTheDocument();
  });

  it('submits cancellation via POST /orders/{id}/refunds and displays server refund amount & masked account', async () => {
    const onOrderUpdated = vi.fn();
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(
        {
          success: true,
          data: {
            refundId: '6b0c2f0e-6a43-4a43-9d0a-0d5a3f1f7a10',
            source: 'cancellation',
            status: 'requested',
            amount: 184000,
            percent: 80,
            account: {
              bankBin: '970436',
              accountNumberMasked: '******6789',
              accountName: 'NGUYEN VAN AN',
            },
            accountIssue: null,
            createdAt: '2026-12-24T03:00:00.000Z',
            completedAt: null,
          },
          message: 'Created',
          timestamp: '2026-12-24T03:00:00.000Z',
        },
        201,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(
      <OrderCancellationPanel
        orderId={ORDER_ID}
        orderStatus="paid"
        version={3}
        cancellation={ALLOWED_CANCELLATION}
        onOrderUpdated={onOrderUpdated}
      />,
    );

    expect(screen.getByText(/184\.000/)).toBeInTheDocument();
    expect(screen.getByText(/80% of payment/)).toBeInTheDocument();

    await fillAndAdvanceToReview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and cancel booking' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(`/orders/${ORDER_ID}/refunds`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      version: 3,
      account: {
        bankBin: '970436',
        accountNumber: '0123456789',
        accountName: 'NGUYEN VAN AN',
      },
    });

    expect(await screen.findByText('Refund request submitted')).toBeInTheDocument();
    expect(screen.getByText('******6789')).toBeInTheDocument();
    expect(screen.getByText(/Vietcombank/)).toBeInTheDocument();
    expect(onOrderUpdated).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid bank account format before reaching the review step', async () => {
    renderWithProviders(
      <OrderCancellationPanel
        orderId={ORDER_ID}
        orderStatus="paid"
        version={3}
        cancellation={ALLOWED_CANCELLATION}
        onOrderUpdated={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cancel booking & request refund' }));
    fireEvent.change(screen.getByLabelText('Account number'), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review details' }));

    expect(await screen.findByText('Select a bank or MoMo wallet.')).toBeInTheDocument();
    expect(screen.getByText('Use 6 to 19 letters or digits')).toBeInTheDocument();
    expect(screen.queryByText('Review receiving account')).not.toBeInTheDocument();
  });

  it('prevents duplicate POST requests on rapid double-click and shows network error on failure', async () => {
    let rejectPending!: (err: unknown) => void;
    const fetchMock = vi.fn().mockImplementationOnce(
      () =>
        new Promise<Response>((_, reject) => {
          rejectPending = reject;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(
      <OrderCancellationPanel
        orderId={ORDER_ID}
        orderStatus="paid"
        version={3}
        cancellation={ALLOWED_CANCELLATION}
        onOrderUpdated={vi.fn()}
      />,
    );

    await fillAndAdvanceToReview();
    const confirmBtn = screen.getByRole('button', { name: 'Confirm and cancel booking' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    rejectPending(new TypeError('Failed to fetch'));
    expect(await screen.findByText('Could not submit receiving account')).toBeInTheDocument();
    expect(
      screen.getByText('Cannot reach the server. Check your connection and try again.'),
    ).toBeInTheDocument();
  });

  it.each<[number, string, RegExp]>([
    [422, 'ORDER.CANCELLATION_CLOSED', /cancellation window has closed/i],
    [422, 'ORDER.ALREADY_USED', /ticket was checked in or concessions were collected/i],
    [409, 'ORDER.VERSION_CONFLICT', /updated elsewhere/i],
  ])('reloads the order and shows a clear notice on %i %s', async (status, code, pattern) => {
    const onOrderUpdated = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse({ success: false, code, message: 'Conflict' }, status)),
    );

    renderWithProviders(
      <OrderCancellationPanel
        orderId={ORDER_ID}
        orderStatus="paid"
        version={3}
        cancellation={ALLOWED_CANCELLATION}
        onOrderUpdated={onOrderUpdated}
      />,
    );

    await fillAndAdvanceToReview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and cancel booking' }));

    expect(await screen.findByText('Unable to cancel booking')).toBeInTheDocument();
    expect(screen.getByText(pattern)).toBeInTheDocument();
    expect(onOrderUpdated).toHaveBeenCalledTimes(1);
  });

  it('returns guest to OTP step when session expires (401) during cancellation', async () => {
    const onSessionExpired = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse({ success: false, code: 'UNAUTHORIZED', message: 'Expired' }, 401),
        ),
    );

    renderWithProviders(
      <OrderCancellationPanel
        orderId={ORDER_ID}
        orderStatus="paid"
        version={3}
        cancellation={ALLOWED_CANCELLATION}
        asGuest
        onOrderUpdated={vi.fn()}
        onSessionExpired={onSessionExpired}
      />,
    );

    await fillAndAdvanceToReview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and cancel booking' }));

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  });
});
