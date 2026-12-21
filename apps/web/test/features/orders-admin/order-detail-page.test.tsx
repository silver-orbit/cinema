import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { OrderDetailPage } from '@/features/orders-admin/order-detail-page';
import { FIXTURE_CINEMAS, KNOWN_ORDER_ID } from '@/features/orders-admin/orders.fixture';
import { createTestQueryClient } from '../../render';
import { adminUser, managerUser } from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

function renderDetail(orderId = KNOWN_ORDER_ID) {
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
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('OrderDetailPage', () => {
  it('renders the booking code, items, payment, collection and timeline', async () => {
    renderDetail();

    expect(await screen.findByRole('heading', { name: /Order BK[A-Z0-9]{6}/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Line items' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Payment' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Collection' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Timeline' })).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to orders/ })).toHaveAttribute(
      'href',
      '/admin/orders',
    );

    // No mutating actions: the only action button is an inert Refund.
    expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /confirm|cancel order/i })).not.toBeInTheDocument();
  });

  it('shows Order not found for an unknown id', async () => {
    renderDetail('0d000000-0000-4000-8000-999999999999');
    expect(await screen.findByText('Order not found')).toBeInTheDocument();
  });

  it('shows Order not found for an order outside the manager cinema', async () => {
    const otherCinema = FIXTURE_CINEMAS.find((c) => c.id !== FIXTURE_CINEMAS[0].id)!;
    useSessionMock.mockReturnValue({
      user: { ...managerUser, cinemaId: otherCinema.id } as SessionUser,
      status: 'authenticated',
    });
    // KNOWN_ORDER_ID belongs to FIXTURE_CINEMAS[0] — out of scope for this manager.
    renderDetail();
    expect(await screen.findByText('Order not found')).toBeInTheDocument();
  });

  it('shows the no-cinema state for a manager without an assigned cinema', async () => {
    useSessionMock.mockReturnValue({
      user: { ...managerUser, cinemaId: null } as SessionUser,
      status: 'authenticated',
    });
    renderDetail();
    expect(await screen.findByText('No cinema assigned')).toBeInTheDocument();
  });
});
