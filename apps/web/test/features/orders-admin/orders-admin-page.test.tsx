import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import {
  FIXTURE_CINEMAS,
  listAdminOrders,
  type AdminOrdersFixtureOptions,
  type AdminOrdersQuery,
} from '@/features/orders-admin/orders.fixture';
import { OrdersAdminPage } from '@/features/orders-admin/orders-admin-page';
import { renderWithProviders } from '../../render';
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

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
  vi.stubGlobal(
    'fetch',
    stubFetch({
      'GET /api/v1/admin/cinemas': () => cinemasPayload(),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('OrdersAdminPage', () => {
  it('renders orders table and cinema filter for admin', async () => {
    renderWithProviders(<OrdersAdminPage />, { path: '/admin/orders' });
    expect(await screen.findByRole('heading', { name: 'Orders' })).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Orders' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Cinema' })).toBeInTheDocument();
    expect(listSpy).toHaveBeenCalled();
  });

  it('hides the cinema filter for a manager and scopes queries to their cinema', async () => {
    useSessionMock.mockReturnValue({ user: manager, status: 'authenticated' });
    renderWithProviders(<OrdersAdminPage />, {
      path: `/admin/orders?cinemaId=${FIXTURE_CINEMAS[1].id}`,
    });

    expect(await screen.findByRole('table', { name: 'Orders' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Cinema' })).not.toBeInTheDocument();
    await waitFor(() => expect(listSpy.mock.calls.at(-1)?.[0].cinemaId).toBe(MANAGER_CINEMA.id));
  });

  it('keeps the customer/code search keyword in state and never puts it in the URL', async () => {
    const { router } = renderWithProviders(<OrdersAdminPage />, { path: '/admin/orders' });
    const search = await screen.findByRole('searchbox', { name: 'Booking code or customer' });
    fireEvent.change(search, { target: { value: 'An Nguyen' } });

    await waitFor(
      () => {
        expect(listSpy.mock.calls.at(-1)?.[0].q).toBe('An Nguyen');
      },
      { timeout: 1000 },
    );
    expect(router.state.location.search).not.toContain('q=');
    expect(router.state.location.search).not.toContain('An');
  });

  it('blocks date ranges over 31 days before calling the orders API', async () => {
    renderWithProviders(<OrdersAdminPage />, {
      path: '/admin/orders?from=2026-11-01&to=2026-12-05',
    });

    expect(await screen.findByText('Date range is limited to 31 days.')).toBeInTheDocument();
    expect(screen.getByText('Invalid date range')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(listSpy).not.toHaveBeenCalled();
  });

  it('shows empty state when no orders match the date range', async () => {
    renderWithProviders(<OrdersAdminPage />, {
      path: '/admin/orders?from=2020-01-01&to=2020-01-05',
    });

    expect(await screen.findByText('No orders in this period')).toBeInTheDocument();
    expect(listAdminOrders).toBeDefined();
  });
});
