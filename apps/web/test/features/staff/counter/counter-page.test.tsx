import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CounterOrderDto, PrintableTicketsDto } from '@/api/generated/model';
import { useSession } from '@/features/auth/session';
import { CounterPage } from '@/features/staff/counter/counter-page';
import { setAppLanguage } from '@/i18n';
import { renderWithProviders } from '../../../render';
import {
  cinemaAdmin,
  err,
  jsonResponse,
  page,
  staffUser,
  stubFetch,
} from '../../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({ useSession: vi.fn(), signOut: vi.fn() }));
vi.mock('qrcode', () => ({
  default: { toDataURL: async (payload: string) => `data:image/png;base64,${payload}` },
}));

const CODE = 'K7M2P9XQ4T';
const ORDER_ID = '2f1d9f53-5b8a-4d38-9d1c-6f3f0c7b9e21';
const screening = {
  showtimeId: '65733d61-0cba-48c7-8428-aa90d8e7b344',
  movieTitle: 'Dune',
  cinemaName: 'Cinema Q1',
  roomName: 'Room 2',
  startAt: '2026-12-26T13:00:00.000Z',
};
const order = (overrides: Partial<CounterOrderDto> = {}): CounterOrderDto => ({
  orderId: ORDER_ID,
  bookingCode: CODE,
  status: 'paid',
  screening,
  seats: [
    { seatLabel: 'A1', seatTypeCode: 'STANDARD', maxOccupancy: 1, checkedInAt: null },
    { seatLabel: 'D5', seatTypeCode: 'COUPLE', maxOccupancy: 2, checkedInAt: null },
  ],
  concessions: [{ label: 'Popcorn L', quantity: 1 }],
  concessionsCollectedAt: null,
  concessionsCollectedBy: null,
  canPrintTickets: true,
  canCollectConcessions: true,
  ...overrides,
});
const collected = {
  concessionsCollectedAt: '2026-12-26T12:20:00.000Z',
  concessionsCollectedBy: { id: 'u-1', fullName: 'Le Thi Hoa' },
};
const sheet: PrintableTicketsDto = {
  bookingCode: CODE,
  screening,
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

type Handler = (init?: RequestInit) => Response | Promise<Response>;
const lookup = vi.fn<Handler>();
const tickets = vi.fn<Handler>();
const collect = vi.fn<Handler>();
const print = vi.fn();
const ok = (data: unknown) => jsonResponse({ success: true, data, message: 'OK', timestamp: '' });

beforeEach(() => {
  lookup.mockImplementation(() => ok(order()));
  tickets.mockImplementation(() => ok(sheet));
  collect.mockImplementation(() => ok({ orderId: ORDER_ID, ...collected }));
  vi.mocked(useSession).mockReturnValue({ user: staffUser, status: 'authenticated' });
  vi.stubGlobal('print', print);
  vi.stubGlobal(
    'fetch',
    stubFetch({
      '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
      'POST /api/v1/admin/orders/lookup': (init) => lookup(init),
      [`/api/v1/admin/orders/${ORDER_ID}/tickets`]: (init) => tickets(init),
      [`POST /api/v1/admin/orders/${ORDER_ID}/concessions/collect`]: (init) => collect(init),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
function search(code = CODE) {
  fireEvent.change(screen.getByLabelText('Booking code'), { target: { value: code } });
  click('Search');
}
async function openOrder() {
  const view = renderWithProviders(<CounterPage />, { path: '/staff/counter' });
  search();
  await screen.findByRole('heading', { name: CODE });
  return view;
}
async function handOver() {
  click('Hand over concessions');
  fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }));
}

describe('CounterPage', () => {
  it('finds an order by its code without putting the code in the URL', async () => {
    const { router } = renderWithProviders(<CounterPage />, { path: '/staff/counter' });
    search(' k7m2-p9xq 4t ');
    expect(await screen.findByRole('heading', { name: CODE })).toBeInTheDocument();
    expect(screen.getByText('26/12/2026 20:00, Room 2, Cinema Q1')).toBeInTheDocument();
    expect(JSON.parse(String(lookup.mock.calls[0]![0]?.body))).toEqual({
      bookingCode: 'k7m2p9xq4t',
    });
    expect(router.state.location.search).toBe('');
  });

  it.each([
    [() => err(404, 'ORDER.NOT_FOUND', 'x'), 'No order at this cinema matches this code.'],
    [() => err(400, 'VALIDATION', 'x'), 'Enter the 10-character booking code.'],
    [() => Promise.reject(new TypeError('offline')), /No response from server/],
  ])('explains a failed search (%#)', async (handler, message) => {
    lookup.mockImplementation(handler);
    renderWithProviders(<CounterPage />);
    search();
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('ignores a slow answer once another order was searched', async () => {
    let answerFirst!: (response: Response) => void;
    lookup
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
      .mockImplementationOnce(() => ok(order({ bookingCode: 'SECOND1234' })));
    renderWithProviders(<CounterPage />);
    search();
    search('SECOND1234');
    await screen.findByRole('heading', { name: 'SECOND1234' });
    answerFirst(ok(order()));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole('heading', { name: CODE })).not.toBeInTheDocument();
  });

  it('prints unused tickets only, as many times as needed', async () => {
    await openOrder();
    click('Prepare paper tickets');
    expect(await screen.findByAltText('Entry QR code for seat A1')).toBeInTheDocument();
    expect(screen.getByText('K7M2 P9XQ 4TBC DEFG')).toBeInTheDocument();
    expect(screen.queryByText('Room 2, seat D5')).not.toBeInTheDocument();
    expect(screen.getByText('1 used ticket is left out.')).toBeInTheDocument();
    click('Print');
    click('Print');
    expect(print).toHaveBeenCalledTimes(2);
  });

  it('can prepare tickets for the next order while the previous ones are still loading', async () => {
    tickets.mockImplementation(() => new Promise(() => {}));
    await openOrder();
    click('Prepare paper tickets');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Prepare paper tickets' })).toBeDisabled(),
    );
    search();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Prepare paper tickets' })).toBeEnabled(),
    );
  });

  it('removes old QR codes and reloads the order when it was cancelled meanwhile', async () => {
    await openOrder();
    click('Prepare paper tickets');
    await screen.findByText('K7M2 P9XQ 4TBC DEFG');
    tickets.mockImplementation(() => err(409, 'ORDER.INVALID_STATUS', 'x'));
    lookup.mockImplementation(() =>
      ok(order({ status: 'cancelled', canPrintTickets: false, canCollectConcessions: false })),
    );
    click('Prepare paper tickets');
    expect(await screen.findByText('Cancelled')).toBeInTheDocument();
    expect(screen.queryByText('K7M2 P9XQ 4TBC DEFG')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /paper|concessions/ })).not.toBeInTheDocument();
  });

  it('tells used tickets apart from tickets that were never issued', async () => {
    lookup.mockImplementation(() => ok(order({ canPrintTickets: false })));
    await openOrder();
    expect(screen.getByText(/have not been issued/)).toBeInTheDocument();
  });

  it('hands concessions over once, after staff confirm', async () => {
    await openOrder();
    await handOver();
    expect(await screen.findByText(/by Le Thi Hoa/)).toHaveTextContent('26/12/2026 19:20');
    expect(screen.queryByRole('button', { name: 'Hand over concessions' })).not.toBeInTheDocument();
    expect(collect).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['another counter was faster', () => err(409, 'ORDER.CONCESSIONS_COLLECTED', 'x')],
    ['the answer was lost', () => Promise.reject(new TypeError('offline'))],
  ])('shows who handed over when %s', async (_, handler) => {
    await openOrder();
    collect.mockImplementation(handler);
    lookup.mockImplementation(() => ok(order({ ...collected, canCollectConcessions: false })));
    await handOver();
    expect(await screen.findByText(/already recorded as handed over/)).toBeInTheDocument();
    expect(screen.getByText(/by Le Thi Hoa/)).toBeInTheDocument();
  });

  it('blocks another attempt until the order can be read again', async () => {
    await openOrder();
    collect.mockRejectedValue(new TypeError('offline'));
    lookup.mockRejectedValueOnce(new TypeError('offline'));
    await handOver();
    expect(await screen.findByText(/may be out of date/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hand over concessions' })).toBeDisabled();

    click('Refresh order');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Hand over concessions' })).toBeEnabled(),
    );
    expect(screen.queryByText(/No response from server/)).not.toBeInTheDocument();
  });

  it('explains when concessions cannot be handed over yet', async () => {
    lookup.mockImplementation(() => ok(order({ canCollectConcessions: false })));
    await openOrder();
    expect(screen.getByText(/from 24 hours before the screening/)).toBeInTheDocument();
  });
});

it('shows an order in Vietnamese', async () => {
  await setAppLanguage('vi');
  renderWithProviders(<CounterPage />, { path: '/staff/counter' });
  fireEvent.change(screen.getByLabelText('Mã đặt chỗ'), { target: { value: CODE } });
  click('Tìm kiếm');

  expect(await screen.findByText('Đã thanh toán')).toBeInTheDocument();
  expect(screen.getByText('D5 (Đôi, 2 khách)')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Giao bắp nước' })).toBeInTheDocument();
});
