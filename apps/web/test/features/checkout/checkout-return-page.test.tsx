import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation, type RouteObject } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { CheckoutReturnPage } from '@/features/checkout/checkout-return-page';
import { rememberPaymentOrder } from '@/features/checkout/checkout.navigation';
import { createTestQueryClient } from '../../render';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const ORDER_ID = '4aade7a2-d45b-4a36-83df-f060bf1dbd5e';

const customerUser: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'customer@example.com',
  fullName: 'Customer Demo',
  phone: null,
  dateOfBirth: null,
  role: 'customer',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderReturnPage(initialUrl: string) {
  const routes: RouteObject[] = [
    { path: '/checkout/return', element: <CheckoutReturnPage /> },
    { path: '/checkout/cancel', element: <CheckoutReturnPage /> },
    { path: '/checkout/:orderId', element: <LocationProbe /> },
    { path: '/account', element: <div>Account Target</div> },
    { path: '/movies', element: <div>Movies Target</div> },
    { path: '/login', element: <div>Login Target</div> },
  ];
  const router = createMemoryRouter(routes, { initialEntries: [initialUrl] });
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

describe('CheckoutReturnPage', () => {
  it.each([
    ['/checkout/return?code=00&id=pay_1&cancel=false&status=PAID&orderCode=123', 'return'],
    ['/checkout/cancel?code=24&id=pay_1&cancel=true&status=CANCELLED&orderCode=123', 'cancel'],
  ])(
    'redirects %s to the remembered checkout with ?payment=%s and drops PayOS params',
    async (url, hint) => {
      useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
      rememberPaymentOrder(ORDER_ID);

      const router = renderReturnPage(url);

      expect(await screen.findByTestId('location')).toHaveTextContent(
        `/checkout/${ORDER_ID}?payment=${hint}`,
      );
      expect(router.state.location.search).toBe(`?payment=${hint}`);
      expect(router.state.location.search).not.toContain('orderCode');
    },
  );

  it('never calls the API or marks anything paid without a remembered order', async () => {
    useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderReturnPage('/checkout/return?code=00&status=PAID&orderCode=999');

    expect(
      await screen.findByRole('heading', {
        name: "We couldn't match this payment to an order",
      }),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText(/Payment confirmed|Booking confirmed/i)).not.toBeInTheDocument();
    // No PayOS param echoed back to the user.
    expect(screen.queryByText(/orderCode|999|PAID/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toContain('/login');
    expect(screen.getByRole('link', { name: 'Browse movies' })).toHaveAttribute('href', '/movies');
  });

  it('offers My account to signed-in customers instead of Sign in', async () => {
    useSessionMock.mockReturnValue({ user: customerUser, status: 'authenticated' });
    renderReturnPage('/checkout/cancel');

    expect(
      await screen.findByRole('heading', {
        name: "We couldn't match this payment to an order",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My account' })).toHaveAttribute('href', '/account');
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  });
});
