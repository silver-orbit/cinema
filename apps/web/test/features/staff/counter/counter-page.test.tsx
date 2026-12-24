import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { useSession, type SessionUser } from '@/features/auth/session';
import { CounterTimeoutError, type CounterOrder } from '@/features/staff/counter/counter.api';
import { CounterPage, type CounterPageProps } from '@/features/staff/counter/counter-page';
import { createTestQueryClient } from '../../../render';
import {
  cinemaAdmin,
  CINEMA_ID,
  page,
  staffUser as baseStaffUser,
  stubFetch,
} from '../../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);
const staffUser: SessionUser = { ...baseStaffUser, cinemaId: CINEMA_ID };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeOrder(overrides: Partial<CounterOrder> = {}): CounterOrder {
  return {
    orderId: 'o-1',
    bookingCode: 'BKG-ONE-001',
    status: 'paid',
    cinemaId: CINEMA_ID,
    cinemaName: 'Rap Demo',
    movieTitle: 'Stellar Odyssey',
    roomName: 'Hall 1',
    showtimeStartAt: '2026-12-20T20:00:00+07:00',
    customerName: 'Demo Guest',
    seats: [
      { label: 'H7', seatTypeCode: 'STANDARD' },
      { label: 'H8', seatTypeCode: 'STANDARD' },
    ],
    concessions: [{ label: 'Popcorn (L)', quantity: 2 }],
    ticketsCollectedAt: null,
    ticketsCollectedBy: null,
    concessionsCollectedAt: null,
    concessionsCollectedBy: null,
    ...overrides,
  };
}

function renderPage(fns: Partial<CounterPageProps> = {}, url = '/staff/counter') {
  useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
  vi.stubGlobal('fetch', stubFetch({ '/api/v1/admin/cinemas': () => page([cinemaAdmin]) }));
  const router = createMemoryRouter(
    [{ path: '/staff/counter', element: <CounterPage {...fns} /> }],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

function typeCode(code: string) {
  fireEvent.change(screen.getByLabelText('Booking code'), { target: { value: code } });
}

function submit(code: string) {
  typeCode(code);
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
}

async function searchFor(order: CounterOrder, code = order.bookingCode) {
  const lookupFn = vi.fn().mockResolvedValue(order);
  renderPage({ lookupFn });
  submit(code);
  await screen.findByText(order.bookingCode);
  return { lookupFn };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CounterPage', () => {
  it('looks up a paid order and hands over tickets then concessions', async () => {
    const order = makeOrder();
    const collectTicketsFn = vi.fn().mockResolvedValue(
      makeOrder({
        ticketsCollectedAt: '2026-12-20T19:55:00+07:00',
        ticketsCollectedBy: 'Demo Staff',
      }),
    );
    const collectConcessionsFn = vi.fn().mockResolvedValue(
      makeOrder({
        ticketsCollectedAt: '2026-12-20T19:55:00+07:00',
        ticketsCollectedBy: 'Demo Staff',
        concessionsCollectedAt: '2026-12-20T19:58:00+07:00',
        concessionsCollectedBy: 'Demo Staff',
      }),
    );
    renderPage({
      lookupFn: vi.fn().mockResolvedValue(order),
      collectTicketsFn,
      collectConcessionsFn,
    });
    submit(order.bookingCode);
    await screen.findByText(order.bookingCode);

    fireEvent.click(screen.getByRole('button', { name: 'Hand over tickets' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hand over' }),
    );
    await screen.findByText(/Tickets handed over/);
    expect(collectTicketsFn).toHaveBeenCalledTimes(1);
    expect(collectTicketsFn.mock.calls[0][0]).toMatchObject({ orderId: 'o-1' });

    fireEvent.click(screen.getByRole('button', { name: 'Hand over concessions' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hand over' }),
    );
    await screen.findByText(/Concessions handed over/);
    expect(collectConcessionsFn).toHaveBeenCalledTimes(1);
  });

  it('lets concessions be collected before tickets', async () => {
    const order = makeOrder();
    const collectConcessionsFn = vi.fn().mockResolvedValue(
      makeOrder({
        concessionsCollectedAt: '2026-12-20T19:58:00+07:00',
        concessionsCollectedBy: 'Demo Staff',
      }),
    );
    renderPage({ lookupFn: vi.fn().mockResolvedValue(order), collectConcessionsFn });
    submit(order.bookingCode);
    await screen.findByText(order.bookingCode);

    fireEvent.click(screen.getByRole('button', { name: 'Hand over concessions' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hand over' }),
    );
    await screen.findByText(/Concessions handed over/);
    expect(collectConcessionsFn).toHaveBeenCalledTimes(1);
    // tickets still collectible afterwards
    expect(screen.getByRole('button', { name: 'Hand over tickets' })).toBeInTheDocument();
  });

  it('normalizes the typed code before the lookup and never puts it in the URL', async () => {
    const order = makeOrder();
    const lookupFn = vi.fn().mockResolvedValue(order);
    const router = renderPage({ lookupFn });
    typeCode('  bkg one 001 ');
    fireEvent.submit(screen.getByLabelText('Booking code').closest('form')!);
    await screen.findByText(order.bookingCode);
    expect(lookupFn).toHaveBeenCalledWith({ bookingCode: 'BKGONE001', cinemaId: CINEMA_ID });
    expect(router.state.location.search).not.toContain('BKG');
    expect(router.state.location.pathname).toBe('/staff/counter');
  });

  it('shows no concessions action for a seats-only order', async () => {
    await searchFor(makeOrder({ concessions: [] }));
    expect(screen.getByText('No concessions in this order')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hand over concessions' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hand over tickets' })).toBeInTheDocument();
  });

  it('shows tickets collected and only the concessions action for a partial order', async () => {
    await searchFor(
      makeOrder({
        ticketsCollectedAt: '2026-12-20T19:10:00+07:00',
        ticketsCollectedBy: 'Lan Nguyen',
      }),
    );
    expect(screen.getByText(/Collected at .* by Lan Nguyen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hand over tickets' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hand over concessions' })).toBeInTheDocument();
  });

  it('shows no actions for a fully collected order', async () => {
    await searchFor(
      makeOrder({
        ticketsCollectedAt: '2026-12-20T18:40:00+07:00',
        ticketsCollectedBy: 'Lan Nguyen',
        concessionsCollectedAt: '2026-12-20T18:41:00+07:00',
        concessionsCollectedBy: 'Lan Nguyen',
      }),
    );
    expect(screen.queryByRole('button', { name: /Hand over/ })).not.toBeInTheDocument();
    expect(screen.getAllByText(/Collected at/)).toHaveLength(2);
  });

  it.each([
    ['pending_payment' as const, 'Payment not completed'],
    ['cancelled' as const, 'Order cancelled'],
    ['expired' as const, 'Order expired'],
  ])('blocks actions for a %s order', async (status, reason) => {
    await searchFor(makeOrder({ status }));
    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hand over/ })).not.toBeInTheDocument();
  });

  it('shows the same "Order not found" for unknown codes', async () => {
    const lookupFn = vi
      .fn()
      .mockRejectedValue(new ApiError(404, 'ORDER.NOT_FOUND', 'Order not found'));
    renderPage({ lookupFn });
    submit('NOPE-000');
    await screen.findByText('Order not found');
  });

  it('double clicking confirm sends one request', async () => {
    const order = makeOrder();
    const gate = deferred<CounterOrder>();
    const collectTicketsFn = vi.fn().mockReturnValue(gate.promise);
    renderPage({ lookupFn: vi.fn().mockResolvedValue(order), collectTicketsFn });
    submit(order.bookingCode);
    await screen.findByText(order.bookingCode);

    fireEvent.click(screen.getByRole('button', { name: 'Hand over tickets' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Hand over' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(collectTicketsFn).toHaveBeenCalledTimes(1);

    gate.resolve(
      makeOrder({
        ticketsCollectedAt: '2026-12-20T19:55:00+07:00',
        ticketsCollectedBy: 'Demo Staff',
      }),
    );
    await screen.findByText(/Tickets handed over/);
  });

  it('keeps the confirm dialog open while the request is sending', async () => {
    const order = makeOrder();
    const gate = deferred<CounterOrder>();
    renderPage({
      lookupFn: vi.fn().mockResolvedValue(order),
      collectTicketsFn: vi.fn().mockReturnValue(gate.promise),
    });
    submit(order.bookingCode);
    await screen.findByText(order.bookingCode);

    fireEvent.click(screen.getByRole('button', { name: 'Hand over tickets' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hand over' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Hand over' })).toBeDisabled(),
    );
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    gate.resolve(
      makeOrder({
        ticketsCollectedAt: '2026-12-20T19:55:00+07:00',
        ticketsCollectedBy: 'Demo Staff',
      }),
    );
    await screen.findByText(/Tickets handed over/);
  });

  it('409 re-reads the order and warns with the server collector', async () => {
    const before = makeOrder();
    const after = makeOrder({
      ticketsCollectedAt: '2026-12-20T19:50:00+07:00',
      ticketsCollectedBy: 'Mai Tran',
    });
    const lookupFn = vi.fn().mockResolvedValueOnce(before).mockResolvedValue(after);
    const collectTicketsFn = vi
      .fn()
      .mockRejectedValue(new ApiError(409, 'COUNTER.ALREADY_COLLECTED', 'Already collected'));
    renderPage({ lookupFn, collectTicketsFn });
    submit(before.bookingCode);
    await screen.findByText(before.bookingCode);

    fireEvent.click(screen.getByRole('button', { name: 'Hand over tickets' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hand over' }),
    );
    await screen.findByText(/Already handed over by Mai Tran/);
    expect(lookupFn).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Hand over tickets' })).not.toBeInTheDocument();
  });

  it('on timeout re-reads first, then Try again reuses the same idempotency key', async () => {
    const before = makeOrder();
    const stillUncollected = makeOrder();
    const lookupFn = vi.fn().mockResolvedValueOnce(before).mockResolvedValue(stillUncollected);
    const collectTicketsFn = vi
      .fn()
      .mockRejectedValueOnce(new CounterTimeoutError())
      .mockResolvedValue(
        makeOrder({
          ticketsCollectedAt: '2026-12-20T19:55:00+07:00',
          ticketsCollectedBy: 'Demo Staff',
        }),
      );
    renderPage({ lookupFn, collectTicketsFn });
    submit(before.bookingCode);
    await screen.findByText(before.bookingCode);

    fireEvent.click(screen.getByRole('button', { name: 'Hand over tickets' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hand over' }),
    );
    await screen.findByText(/Could not confirm/);
    expect(lookupFn).toHaveBeenCalledTimes(2); // the re-read happened first
    const firstKey = collectTicketsFn.mock.calls[0][0].idempotencyKey;

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText(/Tickets handed over/);
    expect(collectTicketsFn).toHaveBeenCalledTimes(2);
    expect(collectTicketsFn.mock.calls[1][0].idempotencyKey).toBe(firstKey);
  });

  it('on timeout where the re-read shows it collected, reports success', async () => {
    const collected = makeOrder({
      ticketsCollectedAt: '2026-12-20T19:55:00+07:00',
      ticketsCollectedBy: 'Demo Staff',
    });
    const lookupFn = vi.fn().mockResolvedValueOnce(makeOrder()).mockResolvedValue(collected);
    renderPage({
      lookupFn,
      collectTicketsFn: vi.fn().mockRejectedValue(new CounterTimeoutError()),
    });
    submit('BKG-ONE-001');
    await screen.findByText('BKG-ONE-001');

    fireEvent.click(screen.getByRole('button', { name: 'Hand over tickets' }));
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Hand over' }),
    );
    await screen.findByText(/Tickets handed over/);
    expect(screen.queryByText(/Could not confirm/)).not.toBeInTheDocument();
  });

  it('a newer lookup is not overwritten by a slower older response', async () => {
    const first = deferred<CounterOrder>();
    const second = deferred<CounterOrder>();
    const lookupFn = vi.fn().mockReturnValueOnce(first.promise).mockReturnValue(second.promise);
    renderPage({ lookupFn });

    submit('AAA-111');
    submit('BBB-222');
    second.resolve(makeOrder({ bookingCode: 'BBB-222' }));
    await screen.findByText('BBB-222');
    first.resolve(makeOrder({ bookingCode: 'AAA-111' }));
    await waitFor(() => expect(lookupFn).toHaveBeenCalledTimes(2));
    expect(screen.getByText('BBB-222')).toBeInTheDocument();
    expect(screen.queryByText('AAA-111')).not.toBeInTheDocument();
  });
});
