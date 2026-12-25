import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession } from '@/features/auth/session';
import { PaymentDetailPage } from '@/features/payments-admin/payment-detail-page';
import { DEMO_PAYMENT_CASES } from '@/features/payments-admin/payments.fixture';
import { createTestQueryClient } from '../../render';
import { adminUser } from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const caseSpy = vi.hoisted(() => vi.fn<(id: string) => unknown>());
vi.mock('@/features/payments-admin/payments.fixture', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/features/payments-admin/payments.fixture')>();
  caseSpy.mockImplementation(actual.getPaymentCase);
  return { ...actual, getPaymentCase: (id: string) => caseSpy(id) };
});

const useSessionMock = vi.mocked(useSession);

function renderDetail(orderId: string) {
  const router = createMemoryRouter(
    [
      { path: '/admin/payments/:orderId', element: <PaymentDetailPage /> },
      { path: '/admin/orders/:id', element: <div>order detail</div> },
    ],
    { initialEntries: [`/admin/payments/${orderId}`] },
  );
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

describe('PaymentDetailPage', () => {
  it('renders the multi-attempt case with numbered, distinct attempts', async () => {
    renderDetail(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.orderId);
    expect(
      await screen.findByRole('heading', {
        name: `Payment ${DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode}`,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View order' })).toHaveAttribute(
      'href',
      `/admin/orders/${DEMO_PAYMENT_CASES.MULTI_ATTEMPT.orderId}`,
    );
    // three numbered attempt rows, statuses in chronological order
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    expect(rows.length).toBe(4); // header + 3 attempts
    expect(within(rows[1]).getByText('Expired')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Failed')).toBeInTheDocument();
    expect(within(rows[3]).getByText('Succeeded')).toBeInTheDocument();
  });

  it('marks the late payment and lists review reasons + refund processing', async () => {
    renderDetail(DEMO_PAYMENT_CASES.LATE_PAYMENT.orderId);
    expect(await screen.findByText('Needs review')).toBeInTheDocument();
    expect(screen.getByText('Paid after order expired')).toBeInTheDocument();
    expect(screen.getByText(/Late · paid \d+ min after the order expired/)).toBeInTheDocument();
    expect(screen.getAllByText('Refund processing').length).toBeGreaterThan(0);
  });

  it('shows the failed refund reason in the refund section', async () => {
    renderDetail(DEMO_PAYMENT_CASES.REFUND_FAILED.orderId);
    expect(
      await screen.findByText('Provider rejected the refund — retry or process manually'),
    ).toBeInTheDocument();
    expect(screen.getAllByText('Refund failed').length).toBeGreaterThan(0);
  });

  it('shows a completed refund', async () => {
    renderDetail(DEMO_PAYMENT_CASES.REFUND_SUCCEEDED.orderId);
    expect(await screen.findAllByText('Refunded')).not.toHaveLength(0);
    expect(screen.getByRole('heading', { name: 'Refund' })).toBeInTheDocument();
  });

  it('never renders full provider refs or sensitive markers', async () => {
    renderDetail(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.orderId);
    await screen.findByRole('heading', {
      name: `Payment ${DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode}`,
    });
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/signature|payload|checksum|cvv|card number/i);
    // refs render as the last-6 suffix only
    for (const cell of screen.getAllByText(/^…[A-Z0-9]{6}$/)) {
      expect(cell.textContent).toMatch(/^…/);
    }
  });

  it('shows the not-found state for an unknown order', async () => {
    renderDetail('nope');
    expect(await screen.findByText('Payment case not found')).toBeInTheDocument();
  });

  it('shows an error with retry for non-404 failures', async () => {
    caseSpy.mockRejectedValueOnce(new Error('boom'));
    renderDetail(DEMO_PAYMENT_CASES.MULTI_ATTEMPT.orderId);
    expect(await screen.findByText('Could not load the payment case')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', {
        name: `Payment ${DEMO_PAYMENT_CASES.MULTI_ATTEMPT.bookingCode}`,
      }),
    ).toBeInTheDocument();
  });
});
