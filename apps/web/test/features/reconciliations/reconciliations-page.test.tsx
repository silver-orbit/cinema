import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminReconciliationRowDto } from '@/api/generated/model';
import { ReconciliationsPage } from '@/features/reconciliations/reconciliations-page';
import { setAppLanguage } from '@/i18n';
import { renderWithProviders } from '../../render';

function makeRow(overrides: Partial<AdminReconciliationRowDto> = {}): AdminReconciliationRowDto {
  return {
    reconciliationId: '3e1b7d40-9c0f-4b9e-8a55-7f0e2d4c6b10',
    status: 'pending',
    reason: 'partial_amount',
    expectedAmount: 230000,
    receivedAmount: 200000,
    orderId: '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21',
    bookingCode: 'K7M2P9XQ4T',
    cinemaName: 'Cinema Q1',
    createdAt: '2026-12-24T02:58:00.000Z',
    ...overrides,
  };
}

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(async () => {
  await act(async () => {
    await setAppLanguage('en');
  });
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('ReconciliationsPage', () => {
  it('defaults to pending cases and renders underpaid, overpaid, and unmatched rows', async () => {
    const rows: AdminReconciliationRowDto[] = [
      makeRow({
        reconciliationId: 'rec-under',
        reason: 'partial_amount',
        expectedAmount: 230000,
        receivedAmount: 200000,
        bookingCode: 'UNDER00001',
      }),
      makeRow({
        reconciliationId: 'rec-over',
        reason: 'amount_mismatch',
        expectedAmount: 230000,
        receivedAmount: 250000,
        bookingCode: 'OVER000002',
      }),
      makeRow({
        reconciliationId: 'rec-unmatched',
        reason: 'payment_not_found',
        expectedAmount: null,
        receivedAmount: 150000,
        orderId: null,
        bookingCode: null,
        cinemaName: null,
      }),
    ];

    const fetchMock = vi.fn(async (_input: string | URL | Request) =>
      jsonRes({
        success: true,
        message: 'OK',
        timestamp: '2026-12-26T10:00:00.000Z',
        data: rows,
        meta: {
          total: 3,
          page: 1,
          limit: 20,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<ReconciliationsPage />, { path: '/admin/reconciliations' });

    expect(await screen.findByText('UNDER00001')).toBeInTheDocument();
    expect(screen.getByText('OVER000002')).toBeInTheDocument();
    expect(screen.getByText('Unmatched payment')).toBeInTheDocument();
    expect(screen.getByText('Payment record not found')).toBeInTheDocument();
    expect(screen.getByText(/Short by/)).toBeInTheDocument();
    expect(screen.getByText(/Over by/)).toBeInTheDocument();

    const firstUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(firstUrl).toContain('/admin/reconciliations');
    expect(firstUrl).toContain('status=pending');
  });

  it('validates order UUID filter before calling API and applies valid UUID filter', async () => {
    const validOrderId = '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21';
    const fetchMock = vi.fn(async (_input: string | URL | Request) =>
      jsonRes({
        success: true,
        message: 'OK',
        timestamp: '2026-12-26T10:00:00.000Z',
        data: [makeRow()],
        meta: {
          total: 1,
          page: 1,
          limit: 20,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<ReconciliationsPage />, { path: '/admin/reconciliations' });
    expect(await screen.findByText('K7M2P9XQ4T')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Invalid booking code instead of UUID is blocked client-side.
    fireEvent.change(screen.getByLabelText('Order ID (optional)'), {
      target: { value: 'K7M2P9XQ4T' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(await screen.findByText('Enter a valid order UUID.')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Valid UUID updates query and calls API with orderId.
    fireEvent.change(screen.getByLabelText('Order ID (optional)'), {
      target: { value: validOrderId },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([u]) => String(u));
      expect(urls.some((u) => u.includes(`orderId=${validOrderId}`))).toBe(true);
    });
  });

  it('renders Vietnamese labels when language is vi', async () => {
    await act(async () => {
      await setAppLanguage('vi');
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonRes({
          success: true,
          message: 'OK',
          timestamp: '2026-12-26T10:00:00.000Z',
          data: [makeRow({ reason: 'paid_after_expiry' })],
          meta: {
            total: 1,
            page: 1,
            limit: 20,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        }),
      ),
    );

    renderWithProviders(<ReconciliationsPage />, { path: '/admin/reconciliations' });
    expect(await screen.findByRole('heading', { name: 'Đối soát thanh toán' })).toBeInTheDocument();
    expect(await screen.findByText('Thanh toán sau khi hết hạn giữ chỗ')).toBeInTheDocument();
  });

  it('shows empty state when no cases match', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonRes({
          success: true,
          message: 'OK',
          timestamp: '2026-12-26T10:00:00.000Z',
          data: [],
          meta: {
            total: 0,
            page: 1,
            limit: 20,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        }),
      ),
    );

    renderWithProviders(<ReconciliationsPage />, { path: '/admin/reconciliations' });
    expect(await screen.findByText('No reconciliation cases found')).toBeInTheDocument();
  });

  it('shows Payment service unavailable on 503 and retries cleanly', async () => {
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        attempts += 1;
        if (attempts === 1) {
          return jsonRes(
            { success: false, code: 'COMMON.SERVICE_UNAVAILABLE', message: 'Unavailable' },
            503,
          );
        }
        return jsonRes({
          success: true,
          message: 'OK',
          timestamp: '2026-12-26T10:00:00.000Z',
          data: [makeRow()],
          meta: {
            total: 1,
            page: 1,
            limit: 20,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        });
      }),
    );

    renderWithProviders(<ReconciliationsPage />, { path: '/admin/reconciliations' });
    expect(await screen.findByText('Payment service unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getByText('K7M2P9XQ4T')).toBeInTheDocument());
  });
});
