import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminRefundRowDto } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { StaffRefundsPage } from '@/features/staff/refunds/staff-refunds-page';
import { createTestQueryClient } from '../../../render';
import { cinemaAdmin, page, staffUser } from '../../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

function makeRow(overrides: Partial<AdminRefundRowDto> = {}): AdminRefundRowDto {
  return {
    refundId: '6b0c2f0e-6a43-4a43-9d0a-0d5a3f1f7a10',
    orderId: '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21',
    bookingCode: 'K7M2P9XQ4T',
    cinemaName: 'Cinema Q1',
    source: 'cancellation',
    status: 'requested',
    amount: 184000,
    bankBin: '970436',
    accountNumberMasked: '******6789',
    createdAt: '2026-12-24T03:00:00.000Z',
    ...overrides,
  };
}

function renderList({
  user = staffUser,
  initialUrl = '/staff/refunds',
  fetchImpl,
}: {
  user?: SessionUser;
  initialUrl?: string;
  fetchImpl: (url: string) => Response;
}) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/api/v1/admin/cinemas')) {
      return new Response(JSON.stringify(page([cinemaAdmin])), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return fetchImpl(url);
  });
  vi.stubGlobal('fetch', fetchMock);

  const router = createMemoryRouter(
    [
      { path: '/staff/refunds', Component: StaffRefundsPage },
      { path: '/staff/refunds/:refundId', element: <div>Refund Detail Target</div> },
    ],
    { initialEntries: [initialUrl] },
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

describe('StaffRefundsPage', () => {
  it('defaults to requested status, distinguishes cancellation (80%) and late payment (100%), and renders all five statuses', async () => {
    const rows: AdminRefundRowDto[] = [
      makeRow({
        refundId: 'r-1',
        bookingCode: 'CANCEL8001',
        source: 'cancellation',
        status: 'requested',
        amount: 184000,
      }),
      makeRow({
        refundId: 'r-2',
        bookingCode: 'LATE100002',
        source: 'late_payment',
        status: 'awaiting_account',
        amount: 230000,
        bankBin: null,
        accountNumberMasked: null,
      }),
      makeRow({ refundId: 'r-3', bookingCode: 'PROC000003', status: 'processing' }),
      makeRow({ refundId: 'r-4', bookingCode: 'DONE000004', status: 'succeeded' }),
      makeRow({ refundId: 'r-5', bookingCode: 'FAIL000005', status: 'failed' }),
    ];

    const { fetchMock } = renderList({
      fetchImpl: () =>
        new Response(
          JSON.stringify({
            success: true,
            message: 'OK',
            timestamp: '2026-12-26T10:00:00.000Z',
            data: rows,
            meta: {
              total: 5,
              page: 1,
              limit: 20,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    expect(await screen.findByText('CANCEL8001')).toBeInTheDocument();
    expect(screen.getByText('LATE100002')).toBeInTheDocument();
    expect(screen.getAllByText('Cancellation (80%)').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Late payment (100%)')).toBeInTheDocument();
    expect(screen.getByText('Awaiting account')).toBeInTheDocument();
    expect(screen.getByText('Processing')).toBeInTheDocument();
    expect(screen.getByText('Succeeded')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();

    const refundCalls = fetchMock.mock.calls
      .map(([u]) => String(u))
      .filter((u) => u.includes('/admin/refunds'));
    expect(refundCalls[0]).toContain('status=requested');
  });

  it('searches by booking code and updates URL query param', async () => {
    const { router } = renderList({
      fetchImpl: () =>
        new Response(
          JSON.stringify({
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
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    const input = await screen.findByLabelText('Booking code');
    fireEvent.change(input, { target: { value: 'K7M2P9XQ4T' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(router.state.location.search).toContain('q=K7M2P9XQ4T'));
  });

  it('hands its filters to the detail page, so going back keeps them', async () => {
    const { router } = renderList({
      initialUrl: '/staff/refunds?status=succeeded&page=2',
      fetchImpl: () => page([makeRow()]),
    });
    fireEvent.click(await screen.findByRole('link', { name: /Open refund for/ }));
    await screen.findByText('Refund Detail Target');
    expect(router.state.location.state).toEqual({ listSearch: '?status=succeeded&page=2' });
  });

  it('renders empty state when no refund requests match', async () => {
    renderList({
      fetchImpl: () =>
        new Response(
          JSON.stringify({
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
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    expect(await screen.findByText('No refund requests found')).toBeInTheDocument();
  });

  it('renders access denied when user lacks refunds:process permission (403)', async () => {
    renderList({
      fetchImpl: () =>
        new Response(
          JSON.stringify({ success: false, code: 'COMMON.FORBIDDEN', message: 'Forbidden' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    expect(await screen.findByText('Access denied')).toBeInTheDocument();
  });
});
