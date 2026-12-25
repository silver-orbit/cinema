import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { useSession, type SessionUser } from '@/features/auth/session';
import { CounterPage } from '@/features/staff/counter/counter-page';
import {
  CounterTimeoutError,
  collectConcessions,
  fetchPrintableTickets,
  lookupOrder,
  type CounterOrder,
  type PrintableTickets,
} from '@/features/staff/counter/counter.api';
import { createTestQueryClient } from '../../../render';
import {
  cinemaAdmin,
  page,
  staffUser,
  stubFetch,
} from '../../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('qrcode', () => ({
  default: {
    toDataURL: vi.fn(async (payload: string) => `data:image/png;base64,${payload}`),
  },
}));

const useSessionMock = vi.mocked(useSession);

const BASE_ORDER: CounterOrder = {
  orderId: 'order-1',
  bookingCode: 'K7M2P9XQ4T',
  status: 'paid',
  screening: {
    showtimeId: 'showtime-1',
    movieTitle: 'Dune',
    cinemaName: 'Cinema Q1',
    roomName: 'Room 2',
    startAt: '2026-12-26T13:00:00.000Z',
  },
  seats: [
    { seatLabel: 'A1', seatTypeCode: 'STANDARD', maxOccupancy: 1, checkedInAt: null },
    { seatLabel: 'D5', seatTypeCode: 'COUPLE', maxOccupancy: 2, checkedInAt: null },
  ],
  concessions: [{ label: 'Popcorn L', quantity: 1 }],
  concessionsCollectedAt: null,
  concessionsCollectedBy: null,
  canPrintTickets: true,
  canCollectConcessions: true,
};

const PRINTABLE_SINGLE: PrintableTickets = {
  bookingCode: 'K7M2P9XQ4T',
  screening: BASE_ORDER.screening,
  tickets: [
    {
      ticketId: 't-1',
      seatLabel: 'A1',
      seatTypeCode: 'STANDARD',
      maxOccupancy: 1,
      status: 'issued',
      ticketCode: 'K7M2P9XQ4TBCDEFG',
      qrPayload: 'K7M2P9XQ4TBCDEFG',
      issuedAt: '2026-12-24T03:00:00.000Z',
    },
  ],
};

const PRINTABLE_MULTI: PrintableTickets = {
  bookingCode: 'K7M2P9XQ4T',
  screening: BASE_ORDER.screening,
  tickets: [
    {
      ticketId: 't-1',
      seatLabel: 'A1',
      seatTypeCode: 'STANDARD',
      maxOccupancy: 1,
      status: 'issued',
      ticketCode: 'K7M2P9XQ4TBCDEFG',
      qrPayload: 'K7M2P9XQ4TBCDEFG',
      issuedAt: '2026-12-24T03:00:00.000Z',
    },
    {
      ticketId: 't-2',
      seatLabel: 'D5',
      seatTypeCode: 'COUPLE',
      maxOccupancy: 2,
      status: 'checked_in',
      ticketCode: null,
      qrPayload: null,
      issuedAt: '2026-12-24T03:00:00.000Z',
    },
  ],
};

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderPage({
  user = staffUser,
  lookupFn = vi.fn<typeof lookupOrder>(async () => BASE_ORDER),
  fetchPrintableTicketsFn = vi.fn<typeof fetchPrintableTickets>(async () => PRINTABLE_SINGLE),
  collectConcessionsFn = vi.fn<typeof collectConcessions>(async () => ({
    orderId: BASE_ORDER.orderId,
    concessionsCollectedAt: '2026-12-26T12:20:00.000Z',
    concessionsCollectedBy: { id: 'u-1', fullName: 'Le Thi Hoa' },
  })),
  printFn = vi.fn(),
}: {
  user?: SessionUser;
  lookupFn?: typeof lookupOrder;
  fetchPrintableTicketsFn?: typeof fetchPrintableTickets;
  collectConcessionsFn?: typeof collectConcessions;
  printFn?: () => void;
} = {}) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  vi.stubGlobal(
    'fetch',
    stubFetch({
      '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
    }),
  );
  const router = createMemoryRouter(
    [
      {
        path: '/staff/counter',
        element: (
          <CounterPage
            lookupFn={lookupFn}
            fetchPrintableTicketsFn={fetchPrintableTicketsFn}
            collectConcessionsFn={collectConcessionsFn}
            printFn={printFn}
          />
        ),
      },
    ],
    { initialEntries: ['/staff/counter'] },
  );
  const utils = render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, lookupFn, fetchPrintableTicketsFn, collectConcessionsFn, printFn, ...utils };
}

function searchFor(code: string) {
  fireEvent.change(screen.getByLabelText('Booking code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('CounterPage', () => {
  it('looks up an order, prints paper tickets and allows unlimited reprints', async () => {
    const printFn = vi.fn();
    const fetchPrintableTicketsFn = vi.fn<typeof fetchPrintableTickets>(
      async () => PRINTABLE_SINGLE,
    );
    const { router } = renderPage({ fetchPrintableTicketsFn, printFn });

    searchFor('K7M2P9XQ4T');
    expect(await screen.findByText('K7M2P9XQ4T')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hand over tickets' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Print tickets' }));
    expect(await screen.findByText(/Paper tickets \(1 ready to print\)/)).toBeInTheDocument();
    expect(screen.getByText('K7M2 P9XQ 4TBC DEFG')).toBeInTheDocument();
    expect(await screen.findByAltText('Entry QR code for seat A1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Print paper tickets' }));
    expect(printFn).toHaveBeenCalledTimes(1);

    // Reprinting is allowed any number of times.
    fireEvent.click(screen.getByRole('button', { name: 'Reprint tickets' }));
    expect(fetchPrintableTicketsFn).toHaveBeenCalledTimes(2);

    // Booking code is never placed in the URL.
    expect(router.state.location.search).not.toContain('K7M2');
  });

  it('shows multi-ticket print preview and withholds QR/code for already checked-in tickets', async () => {
    renderPage({
      fetchPrintableTicketsFn: vi.fn<typeof fetchPrintableTickets>(async () => PRINTABLE_MULTI),
    });

    searchFor('K7M2P9XQ4T');
    await screen.findByText('K7M2P9XQ4T');
    fireEvent.click(screen.getByRole('button', { name: 'Print tickets' }));

    expect(await screen.findByText(/Paper tickets \(1 ready to print\)/)).toBeInTheDocument();
    expect(
      screen.getByText(/Already checked in\. This ticket cannot be reprinted\./),
    ).toBeInTheDocument();
    expect(await screen.findByAltText('Entry QR code for seat A1')).toBeInTheDocument();
    expect(screen.queryByAltText('Entry QR code for seat D5')).not.toBeInTheDocument();
  });

  it('hides actions for unpaid and cancelled orders', async () => {
    const lookupFn = vi
      .fn<typeof lookupOrder>()
      .mockResolvedValueOnce({
        ...BASE_ORDER,
        status: 'pending',
        canPrintTickets: false,
        canCollectConcessions: false,
      })
      .mockResolvedValueOnce({
        ...BASE_ORDER,
        bookingCode: 'CXLORDER01',
        status: 'cancelled',
        canPrintTickets: false,
        canCollectConcessions: false,
      });
    renderPage({ lookupFn });

    searchFor('K7M2P9XQ4T');
    expect(await screen.findByText('Payment not completed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print tickets' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hand over concessions' })).not.toBeInTheDocument();

    searchFor('CXLORDER01');
    expect(await screen.findByText('Order cancelled')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Print tickets' })).not.toBeInTheDocument();
  });

  it('shows empty concessions message and already-collected status', async () => {
    const lookupFn = vi
      .fn<typeof lookupOrder>()
      .mockResolvedValueOnce({
        ...BASE_ORDER,
        concessions: [],
        canCollectConcessions: false,
      })
      .mockResolvedValueOnce({
        ...BASE_ORDER,
        bookingCode: 'DONEORDER1',
        concessionsCollectedAt: '2026-12-26T12:15:00.000Z',
        concessionsCollectedBy: { id: 'u-1', fullName: 'Le Thi Hoa' },
        canCollectConcessions: false,
      });
    renderPage({ lookupFn });

    searchFor('K7M2P9XQ4T');
    expect(await screen.findByText('No concessions in this order')).toBeInTheDocument();

    searchFor('DONEORDER1');
    expect(await screen.findByText(/Collected at .* by Le Thi Hoa/)).toBeInTheDocument();
  });

  it('hands over concessions after confirmation', async () => {
    const collectConcessionsFn = vi.fn<typeof collectConcessions>(async () => ({
      orderId: BASE_ORDER.orderId,
      concessionsCollectedAt: '2026-12-26T12:20:00.000Z',
      concessionsCollectedBy: { id: 'u-1', fullName: 'Le Thi Hoa' },
    }));
    renderPage({ collectConcessionsFn });

    searchFor('K7M2P9XQ4T');
    await screen.findByText('K7M2P9XQ4T');

    fireEvent.click(screen.getByRole('button', { name: 'Hand over concessions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }));

    expect(await screen.findByText(/Concessions handed over at/)).toBeInTheDocument();
    expect(screen.getByText(/Collected at .* by Le Thi Hoa/)).toBeInTheDocument();
    expect(collectConcessionsFn).toHaveBeenCalledWith({ orderId: BASE_ORDER.orderId });
  });

  it('handles 409 ORDER.CONCESSIONS_COLLECTED race by refreshing and showing collector', async () => {
    const lookupFn = vi
      .fn<typeof lookupOrder>()
      .mockResolvedValueOnce(BASE_ORDER)
      .mockResolvedValueOnce({
        ...BASE_ORDER,
        concessionsCollectedAt: '2026-12-26T12:18:00.000Z',
        concessionsCollectedBy: { id: 'u-2', fullName: 'Tran Van Binh' },
        canCollectConcessions: false,
      });
    const collectConcessionsFn = vi.fn<typeof collectConcessions>(async () => {
      throw new ApiError(409, 'ORDER.CONCESSIONS_COLLECTED', 'Already collected');
    });
    renderPage({ lookupFn, collectConcessionsFn });

    searchFor('K7M2P9XQ4T');
    await screen.findByText('K7M2P9XQ4T');
    fireEvent.click(screen.getByRole('button', { name: 'Hand over concessions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }));

    expect(await screen.findByText(/Already handed over by Tran Van Binh/)).toBeInTheDocument();
  });

  it('shows clear messages for 422 outside collection window and 429 rate limit', async () => {
    const collectConcessionsFn = vi
      .fn<typeof collectConcessions>()
      .mockRejectedValueOnce(
        new ApiError(422, 'ORDER.OUTSIDE_COLLECTION_WINDOW', 'Outside collection window'),
      )
      .mockRejectedValueOnce(
        new ApiError(429, 'COMMON.TOO_MANY_REQUESTS', 'Too many', [], undefined, 15),
      );
    renderPage({ collectConcessionsFn });

    searchFor('K7M2P9XQ4T');
    await screen.findByText('K7M2P9XQ4T');

    fireEvent.click(screen.getByRole('button', { name: 'Hand over concessions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }));
    expect(
      await screen.findByText(/Concessions can only be handed over within 24 hours/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hand over concessions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }));
    expect(await screen.findByText(/Try again in 15 seconds/)).toBeInTheDocument();
  });

  it('re-reads the order when concession handover loses connection before allowing retry', async () => {
    const lookupFn = vi
      .fn<typeof lookupOrder>()
      .mockResolvedValueOnce(BASE_ORDER)
      .mockRejectedValueOnce(new CounterTimeoutError());
    const collectConcessionsFn = vi.fn<typeof collectConcessions>(async () => {
      throw new CounterTimeoutError();
    });
    renderPage({ lookupFn, collectConcessionsFn });

    searchFor('K7M2P9XQ4T');
    await screen.findByText('K7M2P9XQ4T');

    fireEvent.click(screen.getByRole('button', { name: 'Hand over concessions' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }));

    expect(
      await screen.findByText(/Could not confirm whether concessions were handed over/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hand over concessions' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Refresh order' })).toBeInTheDocument();
  });

  it('clears previous results on a new search and ignores slower out-of-order responses', async () => {
    const slowFirst = deferred<CounterOrder>();
    const secondOrder: CounterOrder = {
      ...BASE_ORDER,
      orderId: 'order-2',
      bookingCode: 'SECOND1234',
      screening: { ...BASE_ORDER.screening, movieTitle: 'Interstellar' },
    };
    const lookupFn = vi
      .fn<typeof lookupOrder>()
      .mockImplementationOnce(() => slowFirst.promise)
      .mockResolvedValueOnce(secondOrder);

    renderPage({ lookupFn });

    searchFor('K7M2P9XQ4T');
    searchFor('SECOND1234');
    expect(await screen.findByText('SECOND1234')).toBeInTheDocument();
    expect(screen.getByText(/Interstellar/)).toBeInTheDocument();

    // First slow response arrives after second search already succeeded.
    slowFirst.resolve(BASE_ORDER);
    await Promise.resolve();
    expect(screen.getByText('SECOND1234')).toBeInTheDocument();
    expect(screen.queryByText('K7M2P9XQ4T')).not.toBeInTheDocument();
  });
});
