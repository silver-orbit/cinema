import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { OrderDetailPage } from '@/features/orders-admin/order-detail-page';
import {
  DEMO_ORDER_IDS,
  FIXTURE_CINEMAS,
  KNOWN_ORDER_ID,
} from '@/features/orders-admin/orders.fixture';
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
    expect(screen.getByRole('heading', { name: 'Tickets' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeInTheDocument();
    expect(screen.getByText('Handing over a ticket is not a check-in.')).toBeInTheDocument();
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Back to orders/ })).toHaveAttribute(
      'href',
      '/admin/orders',
    );

    // No mutating actions: the only action button is an inert Refund.
    expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /confirm|cancel order/i })).not.toBeInTheDocument();
  });

  it('shows "Not collected" for a paid order with no collection', async () => {
    renderDetail(DEMO_ORDER_IDS.notCollected);
    await screen.findByRole('heading', { name: /Order BK/ });
    const notCollected = screen.getAllByText('Not collected');
    expect(notCollected.length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('No concessions')).not.toBeInTheDocument();
  });

  it('shows partial collection: tickets handed over, concessions not', async () => {
    renderDetail(DEMO_ORDER_IDS.partial);
    await screen.findByRole('heading', { name: /Order BK/ });
    expect(screen.getAllByText(/Collected \d{2}\/\d{2}\/\d{4} · \d{2}:\d{2} by /).length).toBe(1);
    expect(screen.getByText('Not collected')).toBeInTheDocument();
  });

  it('shows full collection with the collector name on both rows', async () => {
    renderDetail(DEMO_ORDER_IDS.full);
    await screen.findByRole('heading', { name: /Order BK/ });
    const collected = screen.getAllByText(/Collected \d{2}\/\d{2}\/\d{4} · \d{2}:\d{2} by /);
    expect(collected).toHaveLength(2);
  });

  it('shows "No concessions" for a paid order without concession items', async () => {
    renderDetail(DEMO_ORDER_IDS.noConcessions);
    await screen.findByRole('heading', { name: /Order BK/ });
    expect(screen.getByText('No concessions')).toBeInTheDocument();
  });

  function ticketRows() {
    const section = screen.getByRole('heading', { name: 'Tickets' }).closest('section')!;
    return within(section)
      .getAllByRole('row')
      .slice(1)
      .map((r) => Array.from(r.querySelectorAll('td')).map((td) => td.textContent));
  }

  it('keeps ticket hand-over and check-in as independent columns', async () => {
    renderDetail(DEMO_ORDER_IDS.partial);
    await screen.findByRole('heading', { name: /Order BK/ });
    const rows = ticketRows();
    expect(rows.length).toBeGreaterThan(1);
    // Partial order: all seats handed over, some checked in — both columns differ.
    const handed = rows.map((r) => r[3]);
    const checked = rows.map((r) => r[4]);
    expect(handed.every((v) => v !== '—')).toBe(true);
    expect(checked.some((v) => v === '—')).toBe(true);
    expect(checked.some((v) => v !== '—')).toBe(true);
  });

  it('shows a checked-in-but-not-handed-over ticket on an uncollected order', async () => {
    renderDetail(DEMO_ORDER_IDS.notCollected);
    await screen.findByRole('heading', { name: /Order BK/ });
    const pair = ticketRows().map((r) => [r[3], r[4]]);
    expect(pair.some(([handed, checked]) => handed === '—' && checked !== '—')).toBe(true);
  });

  it('lists activity in ascending order including the collector', async () => {
    renderDetail(DEMO_ORDER_IDS.full);
    await screen.findByRole('heading', { name: /Order BK/ });
    const items = screen.getAllByRole('listitem');
    const times = items
      .map((li) => li.textContent?.match(/(\d{2})\/(\d{2})\/(\d{4}) · (\d{2}):(\d{2})/))
      .filter(Boolean)
      .map((m) => new Date(+m![3], +m![2] - 1, +m![1], +m![4], +m![5]).getTime());
    expect(times.length).toBeGreaterThanOrEqual(4);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(screen.getByText(/handed over at the counter/)).toBeInTheDocument();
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
