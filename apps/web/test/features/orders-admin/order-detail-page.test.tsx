import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession } from '@/features/auth/session';
import {
  DEMO_ORDER_IDS,
  FIXTURE_CINEMAS,
  getAdminOrderDetail,
  type AdminOrderDetail,
  type AdminOrdersFixtureOptions,
} from '@/features/orders-admin/orders.fixture';
import { OrderDetailPage } from '@/features/orders-admin/order-detail-page';
import { createTestQueryClient } from '../../render';
import { adminUser, page, stubFetch } from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const detailSpy = vi.hoisted(() =>
  vi.fn<(id: string, scopeCinemaId?: string, opts?: AdminOrdersFixtureOptions) => unknown>(),
);

vi.mock('@/features/orders-admin/orders.fixture', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/orders-admin/orders.fixture')>();
  detailSpy.mockImplementation(actual.getAdminOrderDetail);
  return {
    ...actual,
    getAdminOrderDetail: (id: string, scopeCinemaId?: string, opts?: AdminOrdersFixtureOptions) =>
      detailSpy(id, scopeCinemaId, opts),
  };
});

const useSessionMock = vi.mocked(useSession);

function renderDetail(orderId: string) {
  const router = createMemoryRouter([{ path: '/admin/orders/:id', element: <OrderDetailPage /> }], {
    initialEntries: [`/admin/orders/${orderId}`],
  });
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
  vi.stubGlobal(
    'fetch',
    stubFetch({
      'GET /api/v1/admin/cinemas': () =>
        page(
          FIXTURE_CINEMAS.map((c) => ({
            id: c.id,
            name: c.name,
            slug: c.name.toLowerCase().replaceAll(' ', '-'),
            status: 'active',
          })),
        ),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('OrderDetailPage', () => {
  it('distinguishes checked-in and not-checked-in tickets and omits ticket hand-over UI', async () => {
    renderDetail(DEMO_ORDER_IDS.partialCheckIn);

    const ticketsTable = await screen.findByRole('table', { name: 'Order tickets' });
    expect(ticketsTable).toHaveTextContent('Checked in');
    expect(ticketsTable).toHaveTextContent('Not checked in');
    expect(screen.queryByText(/Handed over/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refund' })).not.toBeInTheDocument();
  });

  it('renders cancelled tickets, two refund requests, and no-concessions state', async () => {
    renderDetail(DEMO_ORDER_IDS.twoRefundsNoConcessions);

    expect(await screen.findByText('No concessions')).toBeInTheDocument();
    const ticketsTable = screen.getByRole('table', { name: 'Order tickets' });
    expect(ticketsTable).toHaveTextContent('Cancelled');

    const refundsTable = screen.getByRole('table', { name: 'Order refunds' });
    expect(refundsTable.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(refundsTable).toHaveTextContent('Cancellation refund');
    expect(refundsTable).toHaveTextContent('Late payment refund');
  });

  it('renders unknown server timeline.type values without breaking the page', async () => {
    const base = await getAdminOrderDetail(DEMO_ORDER_IDS.partialCheckIn);
    const withUnknown: AdminOrderDetail = {
      ...base,
      timeline: [
        ...base.timeline,
        { type: 'manual_audit_note', at: '2026-12-24T12:00:00.000Z', by: 'Admin User' },
      ],
    };
    detailSpy.mockResolvedValueOnce(withUnknown);

    renderDetail(DEMO_ORDER_IDS.partialCheckIn);
    expect(await screen.findByText('Manual audit note')).toBeInTheDocument();
  });

  it('shows Order not found for unknown order ids', async () => {
    renderDetail('99999999-9999-4999-8999-999999999999');
    expect(await screen.findByText('Order not found')).toBeInTheDocument();
  });
});
