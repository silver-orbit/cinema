import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BookingDetailResponseDataRefundsItem } from '@/api/generated/model';
import { OrderRefundsPanel } from '@/features/bookings';
import { renderWithProviders } from '../../render';

const ORDER_ID = '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21';

function makeRefund(
  overrides: Partial<BookingDetailResponseDataRefundsItem> = {},
): BookingDetailResponseDataRefundsItem {
  return {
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
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('OrderRefundsPanel (#302)', () => {
  it('renders all five refund statuses and both refund sources with masked account details', () => {
    const refunds: BookingDetailResponseDataRefundsItem[] = [
      makeRefund({
        refundId: '11111111-1111-4111-8111-111111111111',
        source: 'late_payment',
        status: 'awaiting_account',
        amount: 230000,
        percent: 100,
        account: null,
      }),
      makeRefund({
        refundId: '22222222-2222-4222-8222-222222222222',
        source: 'cancellation',
        status: 'requested',
        amount: 184000,
        percent: 80,
      }),
      makeRefund({
        refundId: '33333333-3333-4333-8333-333333333333',
        source: 'cancellation',
        status: 'processing',
      }),
      makeRefund({
        refundId: '44444444-4444-4444-8444-444444444444',
        source: 'cancellation',
        status: 'succeeded',
        completedAt: '2026-12-24T08:30:00.000Z',
      }),
      makeRefund({
        refundId: '55555555-5555-4555-8555-555555555555',
        source: 'late_payment',
        status: 'failed',
        percent: 100,
      }),
    ];

    renderWithProviders(
      <OrderRefundsPanel orderId={ORDER_ID} refunds={refunds} onOrderUpdated={vi.fn()} />,
    );

    expect(screen.getByRole('heading', { name: 'Refunds' })).toBeInTheDocument();
    expect(screen.getByText('5 refund requests')).toBeInTheDocument();

    // All 5 statuses
    expect(screen.getByText('Account required')).toBeInTheDocument();
    expect(screen.getByText('Pending transfer')).toBeInTheDocument();
    expect(screen.getByText('Processing')).toBeInTheDocument();
    expect(screen.getByText('Refunded')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();

    // Both sources
    expect(screen.getAllByText('Ticket cancellation refund')).toHaveLength(3);
    expect(screen.getAllByText('Late payment refund')).toHaveLength(2);

    // Masked account and percentages
    expect(screen.getAllByText('******6789').length).toBeGreaterThan(0);
    expect(screen.getByText('Not provided yet')).toBeInTheDocument();
    expect(screen.getAllByText('80% of payment')).toHaveLength(3);
    expect(screen.getAllByText('100% of payment')).toHaveLength(2);

    // Only the awaiting_account refund shows an action button
    expect(screen.getAllByRole('button', { name: /receiving account/i })).toHaveLength(1);
  });

  it('shows staff accountIssue, reviews details, and submits a new receiving account via PUT', async () => {
    const onOrderUpdated = vi.fn();
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: makeRefund({
          status: 'requested',
          accountIssue: null,
          account: {
            bankBin: '970436',
            accountNumberMasked: '******6789',
            accountName: 'NGUYEN VAN AN',
          },
        }),
        message: 'OK',
        timestamp: '2026-12-24T04:00:00.000Z',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const refund = makeRefund({
      status: 'awaiting_account',
      accountIssue: 'Account number does not exist',
    });

    renderWithProviders(
      <OrderRefundsPanel orderId={ORDER_ID} refunds={[refund]} onOrderUpdated={onOrderUpdated} />,
    );

    expect(screen.getByText('Account issue reported')).toBeInTheDocument();
    expect(screen.getByText('Account number does not exist')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Update receiving account' }));

    // Select bank
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Bank or wallet' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Vietcombank' }));

    // Enter account number with spaces and lowercase name
    fireEvent.change(screen.getByLabelText('Account number'), {
      target: { value: '0123 456 789' },
    });
    fireEvent.change(screen.getByLabelText('Account holder name'), {
      target: { value: 'nguyen van an' },
    });

    // Review step
    fireEvent.click(screen.getByRole('button', { name: 'Review details' }));
    expect(await screen.findByText('Review receiving account')).toBeInTheDocument();
    expect(screen.getByText('0123456789')).toBeInTheDocument();
    expect(screen.getByText('NGUYEN VAN AN')).toBeInTheDocument();

    // Confirm and submit
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and submit account' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(`/orders/${ORDER_ID}/refunds/${refund.refundId}/account`);
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({
      bankBin: '970436',
      accountNumber: '0123456789',
      accountName: 'NGUYEN VAN AN',
    });

    expect(await screen.findByText('Receiving account submitted')).toBeInTheDocument();
    expect(onOrderUpdated).toHaveBeenCalledTimes(1);
  });

  it('reloads the order and explains when another tab already submitted (409 REFUND.INVALID_STATUS)', async () => {
    const onOrderUpdated = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            code: 'REFUND.INVALID_STATUS',
            message: 'Refund is not awaiting account',
          },
          409,
        ),
      ),
    );

    const refund = makeRefund({
      source: 'late_payment',
      status: 'awaiting_account',
      amount: 230000,
      percent: 100,
      account: null,
    });

    renderWithProviders(
      <OrderRefundsPanel orderId={ORDER_ID} refunds={[refund]} onOrderUpdated={onOrderUpdated} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Enter receiving account' }));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Bank or wallet' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'MoMo' }));
    fireEvent.change(screen.getByLabelText('MoMo phone number'), {
      target: { value: '0901234567' },
    });
    fireEvent.change(screen.getByLabelText('Account holder name'), {
      target: { value: 'Tran Thi B' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Review details' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and submit account' }));

    expect(await screen.findByText('Refund already updated')).toBeInTheDocument();
    expect(
      screen.getByText(
        'This refund request has already been processed or updated. Reloading your order.',
      ),
    ).toBeInTheDocument();
    expect(onOrderUpdated).toHaveBeenCalledTimes(1);
  });

  it('triggers onSessionExpired when a guest lookup session expires (401) during submission', async () => {
    const onSessionExpired = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          jsonResponse({ success: false, code: 'UNAUTHORIZED', message: 'Expired' }, 401),
        ),
    );

    const refund = makeRefund({
      source: 'late_payment',
      status: 'awaiting_account',
      account: null,
    });

    renderWithProviders(
      <OrderRefundsPanel
        orderId={ORDER_ID}
        refunds={[refund]}
        onOrderUpdated={vi.fn()}
        onSessionExpired={onSessionExpired}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Enter receiving account' }));
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Bank or wallet' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Vietcombank' }));
    fireEvent.change(screen.getByLabelText('Account number'), {
      target: { value: '0123456789' },
    });
    fireEvent.change(screen.getByLabelText('Account holder name'), {
      target: { value: 'Le Van C' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Review details' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm and submit account' }));

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
  });

  it('validates bank account fields client-side before advancing to the review step', async () => {
    const refund = makeRefund({ status: 'awaiting_account', account: null });

    renderWithProviders(
      <OrderRefundsPanel orderId={ORDER_ID} refunds={[refund]} onOrderUpdated={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Enter receiving account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review details' }));

    expect(await screen.findByText('Select a bank or MoMo wallet.')).toBeInTheDocument();
    expect(screen.getByText('Use 6 to 19 letters or digits')).toBeInTheDocument();
    expect(
      screen.getByText('Enter the account holder name (2 to 100 characters).'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Review receiving account')).not.toBeInTheDocument();
  });
});
