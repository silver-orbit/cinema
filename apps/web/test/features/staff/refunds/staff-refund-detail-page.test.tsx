import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminRefundDto } from '@/api/generated/model';
import { useSession } from '@/features/auth/session';
import { StaffRefundDetailPage } from '@/features/staff/refunds/staff-refund-detail-page';
import { createTestQueryClient } from '../../../render';
import { staffUser } from '../../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const REFUND_ID = '6b0c2f0e-6a43-4a43-9d0a-0d5a3f1f7a10';

function makeDetail(overrides: Partial<AdminRefundDto> = {}): AdminRefundDto {
  return {
    refundId: REFUND_ID,
    source: 'cancellation',
    status: 'requested',
    method: 'manual',
    amount: 184000,
    percent: 80,
    account: {
      bankBin: '970436',
      accountNumber: '0123456789',
      accountName: 'NGUYEN VAN AN',
    },
    accountIssue: null,
    transactionRef: null,
    note: null,
    processedBy: null,
    createdAt: '2026-12-24T03:00:00.000Z',
    completedAt: null,
    order: {
      orderId: '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21',
      bookingCode: 'K7M2P9XQ4T',
      status: 'cancelled',
      totalAmount: 230000,
      movieTitle: 'Dune',
      cinemaName: 'Cinema Q1',
      startAt: '2026-12-26T13:00:00.000Z',
    },
    ...overrides,
  };
}

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function detailRes(data: AdminRefundDto) {
  return jsonRes({ success: true, message: 'OK', timestamp: new Date().toISOString(), data });
}

const NEW_ACCOUNT = {
  bankBin: '970415',
  accountNumber: '9988776655',
  accountName: 'TRAN THI B',
};

async function enterReference(reference: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'Refund' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Transaction reference'), {
    target: { value: reference },
  });
  return dialog;
}

function renderDetail(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
  const fetchMock = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return fetchImpl(url, init);
  });
  vi.stubGlobal('fetch', fetchMock);

  const router = createMemoryRouter(
    [
      { path: '/staff/refunds/:refundId', Component: StaffRefundDetailPage },
      { path: '/staff/refunds', element: <div>Refunds List</div> },
    ],
    { initialEntries: [`/staff/refunds/${REFUND_ID}`] },
  );
  const rendered = render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...rendered, router, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('StaffRefundDetailPage', () => {
  it('validates empty transaction reference, then completes refund with sentTo and updates to succeeded', async () => {
    let current = makeDetail();
    const completeBodies: unknown[] = [];

    renderDetail(async (url, init) => {
      if (init?.method === 'POST' && url.endsWith('/complete')) {
        completeBodies.push(JSON.parse(String(init.body)));
        current = makeDetail({
          status: 'succeeded',
          transactionRef: 'FT26358123456',
          processedBy: 'Le Thi Hoa',
          completedAt: '2026-12-26T10:30:00.000Z',
        });
        return jsonRes({
          success: true,
          message: 'OK',
          timestamp: new Date().toISOString(),
          data: current,
        });
      }
      return jsonRes({
        success: true,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: current,
      });
    });

    expect(await screen.findByText('0123456789')).toBeInTheDocument();
    expect(screen.getByText('NGUYEN VAN AN')).toBeInTheDocument();
    expect(screen.getByText('Vietcombank')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
    const dialog = await screen.findByRole('dialog');

    // Empty transaction reference is rejected locally.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm refund' }));
    expect(
      await within(dialog).findByText(/Enter the bank transaction reference/i),
    ).toBeInTheDocument();
    expect(completeBodies).toHaveLength(0);

    fireEvent.change(within(dialog).getByLabelText('Transaction reference'), {
      target: { value: 'FT26358123456' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm refund' }));

    expect(await screen.findByText('Transfer recorded')).toBeInTheDocument();
    expect(screen.getByText('FT26358123456')).toBeInTheDocument();
    expect(completeBodies).toEqual([
      {
        sentTo: { bankBin: '970436', accountNumberLast4: '6789' },
        transactionRef: 'FT26358123456',
      },
    ]);
  });

  it('reports a wrong bank account with confirmation and moves status to awaiting_account', async () => {
    let current = makeDetail();
    const failBodies: unknown[] = [];

    renderDetail(async (url, init) => {
      if (init?.method === 'POST' && url.endsWith('/fail')) {
        failBodies.push(JSON.parse(String(init.body)));
        current = makeDetail({
          status: 'awaiting_account',
          accountIssue: 'Account number does not exist',
        });
        return jsonRes({
          success: true,
          message: 'OK',
          timestamp: new Date().toISOString(),
          data: current,
        });
      }
      return jsonRes({
        success: true,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: current,
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Report wrong account' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.change(within(dialog).getByLabelText('Reason for customer'), {
      target: { value: 'Account number does not exist' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm wrong account' }));

    expect(await screen.findByText('Awaiting account')).toBeInTheDocument();
    expect(failBodies).toEqual([{ reason: 'Account number does not exist' }]);
    // The API keeps the wrong account, which must not hide the way to enter another one.
    expect(screen.getByText(/Do not transfer/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enter account for customer' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Refund' })).not.toBeInTheDocument();
  });

  it('handles 409 REFUND.INVALID_STATUS when another staff member already handled the refund', async () => {
    let current = makeDetail();

    renderDetail(async (url, init) => {
      if (init?.method === 'POST' && url.endsWith('/complete')) {
        current = makeDetail({
          status: 'succeeded',
          transactionRef: 'FT999',
          processedBy: 'Other Staff',
          completedAt: '2026-12-26T10:35:00.000Z',
        });
        return jsonRes(
          { success: false, code: 'REFUND.INVALID_STATUS', message: 'Invalid status' },
          409,
        );
      }
      return jsonRes({
        success: true,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: current,
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Transaction reference'), {
      target: { value: 'FT123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm refund' }));

    expect(await screen.findByText('Refund already handled')).toBeInTheDocument();
    expect(await screen.findByText('Other Staff')).toBeInTheDocument();
  });

  it('locks actions after a network timeout until staff refreshes the refund status', async () => {
    const current = makeDetail();
    let getCount = 0;

    renderDetail(async (_url, init) => {
      if (init?.method === 'POST') {
        throw new TypeError('Failed to fetch');
      }
      getCount += 1;
      return jsonRes({
        success: true,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: current,
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Transaction reference'), {
      target: { value: 'FT123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm refund' }));

    expect(await screen.findByText('No response from server')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();

    const beforeRefresh = getCount;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh status' }));
    await waitFor(() => expect(getCount).toBeGreaterThan(beforeRefresh));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Refund' })).toBeEnabled());
  });

  it('locks actions after a 502, because the transfer may already be recorded', async () => {
    renderDetail(async (_url, init) =>
      init?.method === 'POST'
        ? new Response('Bad gateway', { status: 502 })
        : detailRes(makeDetail()),
    );
    const dialog = await enterReference('FT123');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm refund' }));
    expect(await screen.findByText('No response from server')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();
  });

  it('never records an old transfer against an account the customer entered later', async () => {
    let current = makeDetail();
    const bodies: unknown[] = [];
    renderDetail(async (_url, init) => {
      if (init?.method !== 'POST') return detailRes(current);
      bodies.push(JSON.parse(String(init.body)));
      current = makeDetail({ account: NEW_ACCOUNT });
      return jsonRes({ success: false, code: 'REFUND.ACCOUNT_CHANGED', message: 'x' }, 409);
    });
    const dialog = await enterReference('FT-OLD');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm refund' }));

    expect(await screen.findByText('Receiving account changed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();
    expect(bodies).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Use the new account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Refund' }));
    const reopened = await screen.findByRole('dialog');
    expect(within(reopened).getByLabelText('Transaction reference')).toHaveValue('');
    expect(reopened).toHaveTextContent('9988776655');
  });

  it('closes the dialog and warns when a background reload brings another account', async () => {
    let current = makeDetail();
    renderDetail(async () => detailRes(current));
    await enterReference('FT-OLD');

    current = makeDetail({ account: NEW_ACCOUNT });
    act(() => {
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });

    expect(await screen.findByText('Receiving account changed')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();
  });

  it('enters an account for the customer only after a bank is chosen and reviewed', async () => {
    let current = makeDetail({ status: 'awaiting_account', account: null });
    const bodies: unknown[] = [];
    renderDetail(async (_url, init) => {
      if (init?.method === 'PUT') {
        bodies.push(JSON.parse(String(init.body)));
        current = makeDetail();
      }
      return detailRes(current);
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Enter account for customer' }));
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText('Account number'), {
      target: { value: '0123 456 789' },
    });
    fireEvent.change(dialog.getByLabelText('Account holder name'), {
      target: { value: 'nguyen van an' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Review details' }));
    expect(await dialog.findByText('Select a bank or MoMo wallet.')).toBeInTheDocument();

    fireEvent.keyDown(dialog.getByRole('combobox', { name: 'Bank or wallet' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Vietcombank' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Review details' }));
    fireEvent.click(await dialog.findByRole('button', { name: 'Save account' }));
    expect(await dialog.findByText('Enter the transfer note from the receipt.')).toBeVisible();

    fireEvent.change(dialog.getByLabelText('Transfer note from receipt'), {
      target: { value: 'DH7890123' },
    });
    fireEvent.click(dialog.getByRole('button', { name: 'Save account' }));
    expect(await screen.findByRole('button', { name: 'Refund' })).toBeEnabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(bodies).toEqual([
      {
        transferNote: 'DH7890123',
        bankBin: '970436',
        accountNumber: '0123456789',
        accountName: 'NGUYEN VAN AN',
      },
    ]);
  });

  it('shows Access denied on 403', async () => {
    renderDetail(async () =>
      jsonRes({ success: false, code: 'COMMON.FORBIDDEN', message: 'Forbidden' }, 403),
    );
    expect(await screen.findByText('Access denied')).toBeInTheDocument();
  });
});
