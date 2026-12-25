import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession } from '@/features/auth/session';
import { DEMO_PAYMENT_CASES } from '@/features/payments-admin/payments.fixture';
import { PaymentsAdminPage } from '@/features/payments-admin/payments-admin-page';
import type { PaymentCasesQuery } from '@/features/payments-admin/payments.fixture';
import { createTestQueryClient } from '../../render';
import { adminUser } from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const listSpy = vi.hoisted(() => vi.fn<(q: PaymentCasesQuery) => unknown>());
vi.mock('@/features/payments-admin/payments.fixture', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/payments-admin/payments.fixture')>();
  listSpy.mockImplementation(actual.listPaymentCases);
  return {
    ...actual,
    listPaymentCases: (q: PaymentCasesQuery) => listSpy(q),
  };
});

const useSessionMock = vi.mocked(useSession);

function renderPage(path = '/admin/payments') {
  const router = createMemoryRouter([{ path: '/admin/payments', element: <PaymentsAdminPage /> }], {
    initialEntries: [path],
  });
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const lastListQuery = (): PaymentCasesQuery => listSpy.mock.calls.at(-1)![0];

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('PaymentsAdminPage', () => {
  it('lists payment cases with badges and links to the detail', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Payments' })).toBeInTheDocument();
    expect(
      await screen.findByText(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Needs review').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('link', { name: DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode }),
    ).toHaveAttribute('href', `/admin/payments/${DEMO_PAYMENT_CASES.MULTI_ATTEMPT.orderId}`);
    await waitFor(() => expect(lastListQuery().page).toBe(1));
  });

  it('filters by status and booking code via the URL', async () => {
    renderPage('/admin/payments?status=late_payment');
    await waitFor(() => expect(lastListQuery().status).toBe('late_payment'));
    expect(
      await screen.findByText(DEMO_PAYMENT_CASES.LATE_PAYMENT.bookingCode),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    fireEvent.change(screen.getByLabelText('Booking code'), {
      target: { value: DEMO_PAYMENT_CASES.REFUND_SUCCEEDED.bookingCode.slice(0, 5) },
    });
    await waitFor(
      () =>
        expect(lastListQuery().q).toBe(DEMO_PAYMENT_CASES.REFUND_SUCCEEDED.bookingCode.slice(0, 5)),
      { timeout: 1500 },
    );
    expect(
      await screen.findByText(DEMO_PAYMENT_CASES.REFUND_SUCCEEDED.bookingCode),
    ).toBeInTheDocument();
    // keepPreviousData holds the old page until the filtered result lands
    await waitFor(() =>
      expect(
        screen.queryByText(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode),
      ).not.toBeInTheDocument(),
    );
  });

  it('shows the no-match message for an unmatched filter', async () => {
    renderPage('/admin/payments?q=ZZZZ');
    expect(
      await screen.findByText('No payment cases match the current filters'),
    ).toBeInTheDocument();
  });

  it('shows an error with retry and recovers', async () => {
    listSpy.mockRejectedValueOnce(new Error('boom'));
    renderPage();
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
    expect(
      await screen.findByText(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode),
    ).toBeInTheDocument();
  });
});
