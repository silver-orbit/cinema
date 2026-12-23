import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowtimeAdmin } from '@/api/generated/model';
import { CancelShowtimeDialog } from '@/features/showtimes-admin/cancel-showtime-dialog';
import type { CancellationImpact } from '@/features/showtimes-admin/cancellation-impact.fixture';
import { fetchCancellationImpact } from '@/features/showtimes-admin/cancellation-impact.fixture';
import { createTestQueryClient } from '../../render';
import { calls, jsonResponse, makeSchedule, SHOWTIME_ID, stubFetch } from './showtimes-admin.mocks';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock('@/features/showtimes-admin/cancellation-impact.fixture', () => ({
  fetchCancellationImpact: vi.fn(),
  // mirror the real predicate so the dialog branches as in production
  hasBookings: (i: CancellationImpact) => i.paidOrders + i.pendingOrders + i.activeHolds > 0,
}));

const fetchImpact = vi.mocked(fetchCancellationImpact);

const ST_URL = `/api/v1/admin/showtimes/${SHOWTIME_ID}`;
const showtime = makeSchedule({ status: 'published', phase: 'scheduled' }) as ShowtimeAdmin;

const ZERO: CancellationImpact = {
  showtimeId: SHOWTIME_ID,
  paidOrders: 0,
  pendingOrders: 0,
  activeHolds: 0,
  ticketsSold: 0,
  seatsHeld: 0,
  concessionItems: 0,
  paidAmount: 0,
};

const BOOKED: CancellationImpact = {
  showtimeId: SHOWTIME_ID,
  paidOrders: 4,
  pendingOrders: 2,
  activeHolds: 1,
  ticketsSold: 11,
  seatsHeld: 3,
  concessionItems: 6,
  paidAmount: 1350000,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderDialog(onOpenChange = vi.fn()) {
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <CancelShowtimeDialog open showtime={showtime} onOpenChange={onOpenChange} />
    </QueryClientProvider>,
  );
  return onOpenChange;
}

const confirm = () =>
  within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel screening' });

beforeEach(() => {
  calls.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('CancelShowtimeDialog impact preview', () => {
  it('disables confirm while the impact is loading', async () => {
    const gate = deferred<CancellationImpact>();
    fetchImpact.mockReturnValue(gate.promise);
    renderDialog();
    expect(
      within(await screen.findByRole('dialog')).getByRole('status', {
        name: 'Checking bookings',
      }),
    ).toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    gate.resolve(ZERO);
    await waitFor(() => expect(confirm()).toBeEnabled());
  });

  it('zero impact: confirm sends the real cancel request', async () => {
    fetchImpact.mockResolvedValue(ZERO);
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [`POST ${ST_URL}/cancel`]: () =>
          jsonResponse({ success: true, data: { ...showtime, status: 'cancelled' } }),
      }),
    );
    renderDialog();
    await waitFor(() => expect(confirm()).toBeEnabled());
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST' && c.url === `${ST_URL}/cancel`)).toHaveLength(
        1,
      ),
    );
  });

  it('with bookings: shows counts, needs the checkbox, never calls cancel', async () => {
    fetchImpact.mockResolvedValue(BOOKED);
    vi.stubGlobal('fetch', stubFetch({}));
    const onOpenChange = renderDialog();
    await screen.findByText('Cancel a screening with bookings?');
    expect(screen.getByText('4 paid orders')).toBeInTheDocument();
    expect(screen.getByText('11 tickets sold')).toBeInTheDocument();
    expect(screen.getByText('Sample data')).toBeInTheDocument();
    expect(confirm()).toBeDisabled();

    fireEvent.click(screen.getByLabelText('I have reviewed the affected bookings'));
    await waitFor(() => expect(confirm()).toBeEnabled());
    fireEvent.click(confirm());
    await screen.findByText(/not available yet\. Nothing was changed/);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(calls.filter((c) => c.url.endsWith('/cancel'))).toHaveLength(0);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('Keep screening closes without a request', async () => {
    fetchImpact.mockResolvedValue(BOOKED);
    vi.stubGlobal('fetch', stubFetch({}));
    const onOpenChange = renderDialog();
    await screen.findByText('Cancel a screening with bookings?');
    fireEvent.click(screen.getByRole('button', { name: 'Keep screening' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(calls.filter((c) => c.url.endsWith('/cancel'))).toHaveLength(0);
  });

  it('impact error: shows an alert, Try again refetches, confirm stays disabled', async () => {
    fetchImpact.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(BOOKED);
    renderDialog();
    await screen.findByText(/Could not load the affected bookings/);
    expect(confirm()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('Cancel a screening with bookings?');
    expect(fetchImpact).toHaveBeenCalledTimes(2);
  });
});
