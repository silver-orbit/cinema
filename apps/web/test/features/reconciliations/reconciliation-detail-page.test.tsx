import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminPaymentAttemptDto, AdminReconciliationDto } from '@/api/generated/model';
import { ReconciliationDetailPage } from '@/features/reconciliations/reconciliation-detail-page';
import { createTestQueryClient } from '../../render';

const REC_ID = '3e1b7d40-9c0f-4b9e-8a55-7f0e2d4c6b10';
const ORDER_ID = '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21';

function makeDetail(overrides: Partial<AdminReconciliationDto> = {}): AdminReconciliationDto {
  return {
    reconciliationId: REC_ID,
    status: 'pending',
    reason: 'partial_amount',
    expectedAmount: 230000,
    receivedAmount: 200000,
    orderId: ORDER_ID,
    bookingCode: 'K7M2P9XQ4T',
    cinemaName: 'Cinema Q1',
    createdAt: '2026-12-24T02:58:00.000Z',
    paymentId: '5d7e0b1a-1f55-4b1c-9f58-4f0a5e9f1b22',
    occurredAt: '2026-12-24T02:57:30.000Z',
    providerRefSuffix: 'a1b2c3',
    customerName: 'Nguyen Van An',
    customerEmail: 'an@example.com',
    settledPaymentOutcome: null,
    resolution: null,
    note: null,
    resolvedBy: null,
    resolvedAt: null,
    ...overrides,
  };
}

const ATTEMPTS: AdminPaymentAttemptDto[] = [
  {
    paymentId: '5d7e0b1a-1f55-4b1c-9f58-4f0a5e9f1b22',
    orderId: ORDER_ID,
    amount: 230000,
    status: 'succeeded',
    provider: 'payos',
    providerRefSuffix: 'a1b2c3',
    transferNote: 'DH7890123',
    createdAt: '2026-12-24T02:52:00.000Z',
    expiresAt: '2026-12-24T02:57:00.000Z',
  },
];

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderDetail(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) {
  const fetchMock = vi.fn((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return fetchImpl(url, init);
  });
  vi.stubGlobal('fetch', fetchMock);

  const router = createMemoryRouter(
    [
      { path: '/admin/reconciliations/:id', Component: ReconciliationDetailPage },
      { path: '/admin/reconciliations', element: <div>Reconciliations List</div> },
      { path: '/admin/orders/:id', element: <div>Order Detail</div> },
    ],
    { initialEntries: [`/admin/reconciliations/${REC_ID}`] },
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

describe('ReconciliationDetailPage', () => {
  it('shows discrepancy amounts, customer contact, settled warning, and order payment attempts', async () => {
    const detail = makeDetail({ settledPaymentOutcome: 'applied' });
    renderDetail(async (url) => {
      if (url.includes(`/admin/orders/${ORDER_ID}/payments`)) {
        return jsonRes({
          success: true,
          message: 'OK',
          timestamp: new Date().toISOString(),
          data: ATTEMPTS,
        });
      }
      return jsonRes({
        success: true,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: detail,
      });
    });

    expect(await screen.findByText('an@example.com')).toBeInTheDocument();
    expect(screen.getByText('Payment attempt already settled by Core')).toBeInTheDocument();
    expect(screen.getByText(/Short by/)).toBeInTheDocument();
    expect(await screen.findByText('DH7890123')).toBeInTheDocument();
  });

  it('opens and closes an unmatched case (orderId: null) after validating required note', async () => {
    let current = makeDetail({
      orderId: null,
      bookingCode: null,
      cinemaName: null,
      expectedAmount: null,
      receivedAmount: 150000,
      customerName: null,
      customerEmail: null,
      reason: 'unknown_order',
    });
    const closeBodies: unknown[] = [];

    const { fetchMock } = renderDetail(async (url, init) => {
      if (init?.method === 'POST' && url.endsWith('/close')) {
        closeBodies.push(JSON.parse(String(init.body)));
        current = {
          ...current,
          status: 'resolved',
          resolution: 'refunded',
          note: 'Transferred 150,000 VND back to sender',
          resolvedBy: 'Admin Demo',
          resolvedAt: '2026-12-26T11:00:00.000Z',
        };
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

    expect(await screen.findByText('Unmatched payment reconciliation')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/payments'))).toBe(false);

    // Empty note is rejected before opening confirm dialog.
    fireEvent.click(screen.getByRole('button', { name: 'Close case' }));
    expect(await screen.findByText(/Enter a note describing/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Resolution note'), {
      target: { value: 'Transferred 150,000 VND back to sender' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close case' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm close' }));

    expect(await screen.findByText('Case closed (Resolved)')).toBeInTheDocument();
    expect(screen.getByText('Admin Demo')).toBeInTheDocument();
    expect(closeBodies).toEqual([
      {
        status: 'resolved',
        resolution: 'refunded',
        note: 'Transferred 150,000 VND back to sender',
      },
    ]);
  });

  it('reloads and shows who closed the case on 409 RECONCILIATION.ALREADY_CLOSED', async () => {
    let current = makeDetail();

    renderDetail(async (url, init) => {
      if (url.includes(`/admin/orders/${ORDER_ID}/payments`)) {
        return jsonRes({
          success: true,
          message: 'OK',
          timestamp: new Date().toISOString(),
          data: ATTEMPTS,
        });
      }
      if (init?.method === 'POST' && url.endsWith('/close')) {
        current = makeDetail({
          status: 'resolved',
          resolution: 'customer_contacted',
          note: 'Handled by another admin',
          resolvedBy: 'Tran Minh Admin',
          resolvedAt: '2026-12-26T10:55:00.000Z',
        });
        return jsonRes(
          { success: false, code: 'RECONCILIATION.ALREADY_CLOSED', message: 'Already closed' },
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

    fireEvent.change(await screen.findByLabelText('Resolution note'), {
      target: { value: 'Closing now' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close case' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm close' }));

    expect(await screen.findByText('Case already closed')).toBeInTheDocument();
    expect(screen.getByText(/already closed by Tran Minh Admin/)).toBeInTheDocument();
  });

  it('shows Payment service unavailable message on 503 when closing', async () => {
    const current = makeDetail();

    renderDetail(async (url, init) => {
      if (url.includes(`/admin/orders/${ORDER_ID}/payments`)) {
        return jsonRes({
          success: true,
          message: 'OK',
          timestamp: new Date().toISOString(),
          data: [],
        });
      }
      if (init?.method === 'POST' && url.endsWith('/close')) {
        return jsonRes(
          { success: false, code: 'COMMON.SERVICE_UNAVAILABLE', message: 'Payment down' },
          503,
        );
      }
      return jsonRes({
        success: true,
        message: 'OK',
        timestamp: new Date().toISOString(),
        data: current,
      });
    });

    fireEvent.change(await screen.findByLabelText('Resolution note'), {
      target: { value: 'Refunded manually' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close case' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm close' }));

    expect(
      await screen.findByText(/Payment service is temporarily unavailable \(503\)/),
    ).toBeInTheDocument();
  });
});
