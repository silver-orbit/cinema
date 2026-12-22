import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import {
  FIXTURE_CINEMAS,
  type AdminOrdersFixtureOptions,
  type AdminOrdersQuery,
} from '@/features/orders-admin/orders.fixture';
import { OrdersAdminPage } from '@/features/orders-admin/orders-admin-page';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { createTestQueryClient } from '../../render';
import { adminUser, managerUser, page, stubFetch } from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const listSpy = vi.hoisted(() =>
  vi.fn<(q: AdminOrdersQuery, opts?: AdminOrdersFixtureOptions) => unknown>(),
);
vi.mock('@/features/orders-admin/orders.fixture', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/orders-admin/orders.fixture')>();
  listSpy.mockImplementation(actual.listAdminOrders);
  return {
    ...actual,
    listAdminOrders: (q: AdminOrdersQuery, opts?: AdminOrdersFixtureOptions) => listSpy(q, opts),
  };
});

const useSessionMock = vi.mocked(useSession);
const MANAGER_CINEMA = FIXTURE_CINEMAS[0];
const manager: SessionUser = { ...managerUser, cinemaId: MANAGER_CINEMA.id };

const cinemasPayload = () =>
  page(
    FIXTURE_CINEMAS.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.name.toLowerCase().replaceAll(' ', '-'),
      status: 'active',
    })),
  );

function renderPage(path = '/admin/orders') {
  const router = createMemoryRouter(
    [
      { path: '/admin/orders', element: <OrdersAdminPage /> },
      { path: '/admin/orders/:id', element: <div>detail</div> },
    ],
    { initialEntries: [path] },
  );
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function lastListQuery(): AdminOrdersQuery {
  return listSpy.mock.calls.at(-1)![0];
}

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
  vi.stubGlobal('fetch', stubFetch({ 'GET /api/v1/admin/cinemas': () => cinemasPayload() }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('OrdersAdminPage', () => {
  it('lists orders for an admin with cinema, status and code filters in the URL', async () => {
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Orders' })).toBeInTheDocument();
    expect(await screen.findAllByText(/^BK[A-Z0-9]{6}$/)).not.toHaveLength(0);
    await waitFor(() => expect(lastListQuery().page).toBe(1));

    // Admin picks a specific cinema -> param lands in the URL and the query.
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Cinema' }), { key: 'ArrowDown' });
    const options = await screen.findAllByRole('option');
    fireEvent.click(options.find((o) => o.textContent === MANAGER_CINEMA.name)!);
    await waitFor(() => expect(lastListQuery().cinemaId).toBe(MANAGER_CINEMA.id));

    // Status filter narrows the query and resets the page.
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Status' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Paid' }));
    await waitFor(() => expect(lastListQuery().status).toBe('paid'));
    await waitFor(() => expect(screen.getAllByText('Paid').length).toBeGreaterThanOrEqual(1));

    // Booking-code search is debounced into `q`.
    fireEvent.change(screen.getByLabelText('Booking code'), {
      target: { value: 'BK' },
    });
    await waitFor(() => expect(lastListQuery().q).toBe('BK'), { timeout: 1500 });
  });

  it('locks a manager to their own cinema and ignores a foreign cinemaId param', async () => {
    useSessionMock.mockReturnValue({ user: manager, status: 'authenticated' });
    const foreign = FIXTURE_CINEMAS[1].id;
    renderPage(`/admin/orders?cinemaId=${foreign}`);

    expect(await screen.findByRole('heading', { name: 'Orders' })).toBeInTheDocument();
    const cinemaSelect = screen.getByRole('combobox', { name: 'Cinema' });
    expect(cinemaSelect).toBeDisabled();
    await waitFor(() => expect(lastListQuery().cinemaId).toBe(MANAGER_CINEMA.id));

    // Only the manager's cinema appears in the rows.
    await waitFor(() => {
      expect(screen.getAllByText(MANAGER_CINEMA.name).length).toBeGreaterThan(0);
    });
    expect(screen.queryByText(FIXTURE_CINEMAS[1].name)).not.toBeInTheDocument();
  });

  it('shows the no-cinema state for a manager without an assigned cinema', async () => {
    useSessionMock.mockReturnValue({
      user: { ...manager, cinemaId: null },
      status: 'authenticated',
    });
    renderPage();

    expect(await screen.findByText('No cinema assigned')).toBeInTheDocument();
    expect(listSpy).not.toHaveBeenCalled();
  });

  it('distinguishes an empty period from no filter matches and recovers from errors', async () => {
    renderPage('/admin/orders?from=2000-01-01&to=2000-01-02');
    expect(await screen.findByText('No orders in this period')).toBeInTheDocument();

    // A filter that matches nothing shows the no-match message instead.
    fireEvent.change(screen.getByLabelText('Booking code'), {
      target: { value: 'ZZZZZZ' },
    });
    expect(await screen.findByText('No orders match the current filters')).toBeInTheDocument();
  });

  it('shows the error state and retries on Try again', async () => {
    listSpy.mockRejectedValueOnce(new Error('fixture down'));
    renderPage();

    expect(await screen.findByText(/fixture down|went wrong/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findAllByText(/^BK[A-Z0-9]{6}$/)).not.toHaveLength(0);
  });

  it('links booking codes to the detail route preserving list filters', async () => {
    renderPage('/admin/orders?status=paid');

    const link = await screen.findByRole('link', { name: /^BK[A-Z0-9]{6}$/ });
    expect(link.getAttribute('href')).toMatch(/^\/admin\/orders\/0d000000-/);
  });

  it('shows a hint when the date range had to be clamped', async () => {
    renderPage('/admin/orders?from=2026-01-10&to=2026-01-01');
    expect(await screen.findByText(/End date was before the start date/)).toBeInTheDocument();
  });

  it('paginates with server-driven page params', async () => {
    // A 31-day window has more than one page of fixture orders.
    const today = businessToday();
    const from = new Date(Date.parse(`${today}T00:00:00Z`) - 30 * 86400000)
      .toISOString()
      .slice(0, 10);
    renderPage(`/admin/orders?from=${from}&to=${today}`);
    await waitFor(() => expect(lastListQuery().page).toBe(1));

    const next = await screen.findByRole('button', { name: /next|go to next page/i });
    fireEvent.click(next);
    await waitFor(() => expect(lastListQuery().page).toBe(2));
  });

  it('shows the real cinema name and orders for a manager whose cinemaId is not in FIXTURE_CINEMAS', async () => {
    const realCinema = {
      id: 'f1111111-1111-4111-8111-111111111111',
      name: 'Rap Demo Real',
      slug: 'rap-demo-real',
      status: 'active',
    };
    vi.stubGlobal('fetch', stubFetch({ 'GET /api/v1/admin/cinemas': () => page([realCinema]) }));
    useSessionMock.mockReturnValue({
      user: { ...managerUser, cinemaId: realCinema.id },
      status: 'authenticated',
    });

    renderPage('/admin/orders');

    const cinemaSelect = await screen.findByRole('combobox', { name: 'Cinema' });
    expect(cinemaSelect).toBeDisabled();
    await waitFor(() => expect(cinemaSelect).toHaveTextContent(realCinema.name));
    await waitFor(() => expect(lastListQuery().cinemaId).toBe(realCinema.id));
    await waitFor(() => expect(screen.getAllByText(realCinema.name).length).toBeGreaterThan(1));
  });

  it('disables Refresh when a manager has no cinema assigned and never queries orders', async () => {
    useSessionMock.mockReturnValue({
      user: { ...manager, cinemaId: null },
      status: 'authenticated',
    });
    renderPage();

    expect(await screen.findByText('No cinema assigned')).toBeInTheDocument();
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    expect(refresh).toBeDisabled();
    fireEvent.click(refresh);
    expect(listSpy).not.toHaveBeenCalled();
  });

  it('preserves status changes made within the booking code search debounce window', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Orders' });

    fireEvent.change(screen.getByLabelText('Booking code'), { target: { value: 'BK1' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Status' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Paid' }));

    await waitFor(() => expect(lastListQuery().status).toBe('paid'));
    await waitFor(
      () => {
        expect(lastListQuery().q).toBe('BK1');
        expect(lastListQuery().status).toBe('paid');
      },
      { timeout: 1500 },
    );
  });

  it('shows Clear filters when only the date range changed and resets the dates', async () => {
    renderPage('/admin/orders?from=2026-01-01&to=2026-01-05');
    const clear = await screen.findByRole('button', { name: 'Clear filters' });
    fireEvent.click(clear);

    const today = businessToday();
    await waitFor(() => expect(lastListQuery().to).toBe(today));
  });
});
