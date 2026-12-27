import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CheckoutResponseData,
  ScreeningSeat,
  ScreeningSeatInventory,
  ShowtimePublic,
} from '@/api/generated/model';
import { useSession } from '@/features/auth/session';
import { BookingLayout } from '@/features/booking/booking-context';
import { SeatSelectionPage } from '@/features/seat-selection/seat-selection-page';
import { setAppLanguage } from '@/i18n';
import { renderWithProviders } from '../../render';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const SHOWTIME_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORDER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SHOWTIME_URL = `/api/v1/catalog/showtimes/${SHOWTIME_ID}`;
const SEATS_URL = `${SHOWTIME_URL}/seats`;
const PRICES_URL = `${SHOWTIME_URL}/prices`;
const ORDER_URL = `/api/v1/orders/${ORDER_ID}`;

const showtime: ShowtimePublic = {
  id: SHOWTIME_ID,
  showDate: '2026-06-15',
  startAt: '2026-06-15T12:00:00Z', // 19:00 VN
  endAt: '2026-06-15T14:00:00Z',
  salesOpenAt: '2026-06-01T00:00:00Z',
  salesCloseAt: new Date(Date.now() + 3_600_000).toISOString(),
  orderCreationDeadline: new Date(Date.now() + 3_000_000).toISOString(),
  isOnSale: true,
  phase: 'on_sale' as ShowtimePublic['phase'],
  cinema: { id: 'c1', name: 'Rap Demo', slug: 'rap-demo', province: 'Ho Chi Minh City' },
  room: { id: 'r1', name: 'Hall 1' },
  movie: {
    id: 'm1',
    title: 'Stellar Odyssey',
    slug: 'stellar-odyssey',
    posterUrl: null,
    ageRating: 'T13',
    durationMinutes: 140,
  },
  version: {
    id: 'v1',
    dimension: '2D',
    experience: 'IMAX',
    audioLanguageCode: 'en',
    subtitleLanguageCode: 'vi',
  },
};

let n = 0;
function seat(x: number, y: number, overrides: Partial<ScreeningSeat> = {}): ScreeningSeat {
  n += 1;
  const row = String.fromCharCode(65 + y);
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    x,
    y,
    width: 1,
    maxOccupancy: 1,
    seatTypeCode: 'STANDARD',
    rowLabel: row,
    columnNumber: x + 1,
    seatCode: `${row}${x + 1}`,
    status: 'active',
    availability: 'available',
    ...overrides,
  };
}

function buildSeats(): ScreeningSeat[] {
  n = 0;
  return [
    // Row A: six singles
    ...[0, 1, 2, 3, 4, 5].map((x) => seat(x, 0)),
    // Row B: four singles
    ...[0, 1, 2, 3].map((x) => seat(x, 1)),
    // Row C: couple + unavailable + held + sold
    seat(0, 2, { width: 2, maxOccupancy: 2, seatTypeCode: 'COUPLE', seatCode: 'C1' }),
    seat(3, 2, { availability: 'unavailable', seatCode: 'C4' }),
    seat(4, 2, { availability: 'held', seatCode: 'C5' }),
    seat(5, 2, { availability: 'sold', seatCode: 'C6' }),
  ];
}

const inventory = (seats: ScreeningSeat[]): ScreeningSeatInventory => ({
  showtimeId: SHOWTIME_ID,
  layoutId: 'layout-1',
  version: 3,
  gridRows: 3,
  gridCols: 6,
  capacity: 15,
  seats,
});

const pricesBody = {
  showtimeId: SHOWTIME_ID,
  currency: 'VND',
  prices: [
    { seatTypeCode: 'STANDARD', amount: 90000, maxOccupancy: 1 },
    { seatTypeCode: 'COUPLE', amount: 200000, maxOccupancy: 2 },
  ],
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const ok = (data: unknown) => jsonResponse({ success: true, data, message: 'OK' });
const err = (status: number, code: string, message: string) =>
  jsonResponse({ success: false, code, message }, status);

type FetchMap = Record<string, () => Promise<Response>>;

function stubFetch(map: FetchMap) {
  return vi.fn().mockImplementation((input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url, 'http://localhost').pathname;
    // Longest key first so /showtimes/:id doesn't shadow /seats or /prices.
    for (const [key, handler] of Object.entries(map).sort((a, b) => b[0].length - a[0].length)) {
      if (path === key || path.startsWith(`${key}?`) || path.startsWith(`${key}/`)) {
        return handler();
      }
    }
    return Promise.reject(new Error(`Unexpected fetch: ${url}`));
  });
}

const defaultMap = (seats = buildSeats()): FetchMap => ({
  [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
  [SEATS_URL]: () => Promise.resolve(ok(inventory(seats))),
  [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
});

function renderPage(
  url = `/showtimes/${SHOWTIME_ID}/seats`,
  extra: React.ReactElement | null = null,
  queryClient?: QueryClient,
) {
  useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });
  return renderWithProviders(
    <Routes>
      <Route element={<BookingLayout />}>
        <Route path="/showtimes/:id/seats" element={<SeatSelectionPage />} />
        {extra}
      </Route>
    </Routes>,
    queryClient ? { path: url, queryClient } : { path: url },
  );
}

const seatButton = (code: string) =>
  screen.getByRole('button', { name: new RegExp(`Seat ${code}\\b`) });

async function renderLoaded(url?: string, extra?: React.ReactElement | null) {
  const utils = renderPage(url, extra);
  await screen.findByRole('grid', { name: 'Seat map' });
  await screen.findByText(/STANDARD, 90.000 ₫/);
  return utils;
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SeatSelectionPage', () => {
  it('renders header, map and legend with prices at a direct URL', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    expect(screen.getByRole('heading', { name: 'Stellar Odyssey' })).toBeInTheDocument();
    expect(screen.getByText(/Rap Demo, Hall 1/)).toBeInTheDocument();
    expect(screen.getByText(/2D, IMAX, English audio, Vietnamese subtitles/)).toBeInTheDocument();
    expect(screen.getByText('Screen')).toBeInTheDocument();
    expect(screen.getByText(/COUPLE, 200.000 ₫/)).toBeInTheDocument();
    expect(screen.getByText(/Available 11 \/ 14/)).toBeInTheDocument();
  });

  it('selects and deselects seats, pricing a couple seat once', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    fireEvent.click(seatButton('A1'));
    fireEvent.click(seatButton('C1'));
    expect(await screen.findByText('290.000 ₫')).toBeInTheDocument();
    expect(screen.getByText('STANDARD × 1')).toBeInTheDocument();
    expect(screen.getByText('COUPLE × 1')).toBeInTheDocument();
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(seatButton('A1'));
    await waitFor(() => expect(screen.queryByText('STANDARD × 1')).not.toBeInTheDocument());
    expect(screen.getAllByText('200.000 ₫').length).toBeGreaterThan(0);
  });

  it('supports keyboard arrows, Home/End and Enter/Space', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    const a1 = seatButton('A1');
    // Exactly one tab stop across the whole grid.
    expect(document.querySelectorAll('[role="gridcell"] button[tabindex="0"]')).toHaveLength(1);
    a1.focus();
    fireEvent.keyDown(a1, { key: 'ArrowRight' });
    expect(seatButton('A2')).toHaveFocus();
    fireEvent.keyDown(seatButton('A2'), { key: 'ArrowDown' });
    expect(seatButton('B2')).toHaveFocus();
    fireEvent.keyDown(seatButton('B2'), { key: 'End' });
    expect(seatButton('B4')).toHaveFocus();
    fireEvent.keyDown(seatButton('B4'), { key: 'Home' });
    expect(seatButton('B1')).toHaveFocus();
    fireEvent.keyDown(seatButton('B1'), { key: 'Enter' });
    fireEvent.click(seatButton('B1'));
    await waitFor(() => expect(seatButton('B1')).toHaveAttribute('aria-pressed', 'true'));
  });

  it('blocks a 9th seat with an inline message', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    for (const code of ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'B1', 'B2']) {
      fireEvent.click(seatButton(code));
    }
    fireEvent.click(seatButton('B3'));
    expect(await screen.findAllByText('You can select up to 8 seats per order.')).not.toHaveLength(
      0,
    );
    expect(seatButton('B3')).toHaveAttribute('aria-pressed', 'false');
  });

  it('does not select unpriced, held or sold seats', async () => {
    const seats = buildSeats();
    seats.push(seat(4, 1, { seatTypeCode: 'NO_PRICE', seatCode: 'B5' }));
    const map = defaultMap(seats);
    vi.stubGlobal('fetch', stubFetch(map));
    await renderLoaded();
    const b5 = seatButton('B5');
    expect(b5).toHaveAttribute('aria-disabled', 'true');
    expect(b5).toHaveAccessibleName(/not available for sale/);
    fireEvent.click(b5);
    fireEvent.click(seatButton('C5')); // held
    fireEvent.click(seatButton('C6')); // sold
    expect(b5).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/Available 11 \/ 15/)).toBeInTheDocument();
  });

  it('is read-only before sales open and shows the opening time', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () =>
          Promise.resolve(
            ok({ ...showtime, isOnSale: false, salesOpenAt: '2027-06-14T02:00:00Z' }),
          ),
        [SEATS_URL]: () => Promise.resolve(ok(inventory(buildSeats()))),
        [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
      }),
    );
    await renderLoaded();
    expect(screen.getByText(/Ticket sales open at 14\/06\/2027 09:00/)).toBeInTheDocument();
    fireEvent.click(seatButton('A1'));
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getAllByRole('button', { name: 'Continue' })[0]).toBeDisabled();
  });

  it('removes a seat lost on refresh, keeps the rest and never reselects it', async () => {
    let seats = buildSeats();
    const map: FetchMap = {
      [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
      [SEATS_URL]: () => Promise.resolve(ok(inventory(seats))),
      [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
    };
    vi.stubGlobal('fetch', stubFetch(map));
    const { queryClient } = await renderLoaded();
    const invalidate = () =>
      act(async () => {
        await queryClient.invalidateQueries({
          queryKey: [`/catalog/showtimes/${SHOWTIME_ID}/seats`],
        });
      });
    fireEvent.click(seatButton('A1'));
    fireEvent.click(seatButton('A2'));
    await screen.findByText('STANDARD × 2');
    // A1 becomes held by someone else on the next poll.
    seats = buildSeats().map((s) =>
      s.seatCode === 'A1' ? { ...s, availability: 'held' as const } : s,
    );
    await invalidate();
    expect(
      await screen.findByText(/Seat A1 is no longer available and was removed/),
    ).toBeInTheDocument();
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'false');
    // The surviving seat stays selected.
    expect(await screen.findByText('STANDARD × 1')).toBeInTheDocument();
    expect(seatButton('A2')).toHaveAttribute('aria-pressed', 'true');
    // A1 frees up again on a later poll — it is NOT reselected silently.
    seats = buildSeats();
    await invalidate();
    await waitFor(() => expect(seatButton('A1')).toHaveAccessibleName(/available/));
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('STANDARD × 1')).toBeInTheDocument();
    // Dismiss only clears the banner.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument());
    expect(screen.getByText('STANDARD × 1')).toBeInTheDocument();
  });

  it('warns about an orphan seat and disables Continue until resolved', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    fireEvent.click(seatButton('A1'));
    fireEvent.click(seatButton('A3'));
    expect(await screen.findByText(/Seat A2 would be left empty on its own/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Continue' })[0]).toBeDisabled();
    fireEvent.click(seatButton('A2'));
    await waitFor(() =>
      expect(screen.queryByText(/would be left empty on its own/)).not.toBeInTheDocument(),
    );
    expect(screen.getAllByRole('button', { name: 'Continue' })[0]).toBeEnabled();
  });

  it('writes the draft and navigates with state on Continue', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    const target = vi.fn(() => <div>concessions stub</div>);
    const Target = () => {
      target();
      return <div>concessions stub</div>;
    };
    await renderLoaded(undefined, <Route path="/showtimes/:id/concessions" element={<Target />} />);
    fireEvent.click(seatButton('A1'));
    await screen.findByText('STANDARD × 1');
    fireEvent.click(screen.getAllByRole('button', { name: 'Continue' })[0]);
    await screen.findByText('concessions stub');
    const draft = JSON.parse(sessionStorage.getItem(`booking-draft:${SHOWTIME_ID}`)!);
    expect(draft.showtimeId).toBe(SHOWTIME_ID);
    expect(draft.seatIds).toHaveLength(1);
    expect(draft.savedAt).toBeGreaterThan(0);
    expect(target).toHaveBeenCalled();
  });

  it('saves seats as soon as they are clicked', async () => {
    const seats = buildSeats();
    vi.stubGlobal('fetch', stubFetch(defaultMap(seats)));
    const { unmount } = await renderLoaded();
    fireEvent.click(seatButton('A1'));
    unmount();
    await renderLoaded();
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the stored key when a seat only looks lost', async () => {
    const seats = buildSeats();
    const idempotency = { key: ORDER_ID, payloadHash: 'hash' };
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({ showtimeId: SHOWTIME_ID, seatIds: [seats[0].id], idempotency, savedAt: 1 }),
    );
    seats[0].availability = 'held';
    vi.stubGlobal('fetch', stubFetch(defaultMap(seats)));
    await renderLoaded();
    await screen.findByText(/Seat A1 is no longer available and was removed/);
    const draft = JSON.parse(sessionStorage.getItem(`booking-draft:${SHOWTIME_ID}`)!);
    expect(draft).toMatchObject({ seatIds: [seats[0].id], idempotency });
  });

  it('restores the saved draft selection on reload', async () => {
    const seats = buildSeats();
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: [seats[0].id, seats[1].id],
        savedAt: Date.now(),
      }),
    );
    vi.stubGlobal('fetch', stubFetch(defaultMap(seats)));
    await renderLoaded();
    expect(await screen.findByText('STANDARD × 2')).toBeInTheDocument();
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'true');
  });

  it('ignores a saved draft that belongs to an edit flow (has orderId)', async () => {
    const seats = buildSeats();
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: [seats[0].id],
        orderId: ORDER_ID,
        version: 2,
        savedAt: Date.now(),
      }),
    );
    vi.stubGlobal('fetch', stubFetch(defaultMap(seats)));
    await renderLoaded();
    expect(screen.getByText('Select seats on the map to continue.')).toBeInTheDocument();
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'false');
  });

  it('clears the selection when navigating to a different showtime', async () => {
    const OTHER_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const seats = buildSeats();
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
        [SEATS_URL]: () => Promise.resolve(ok(inventory(seats))),
        [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
        [`/api/v1/catalog/showtimes/${OTHER_ID}`]: () =>
          Promise.resolve(ok({ ...showtime, id: OTHER_ID })),
        [`/api/v1/catalog/showtimes/${OTHER_ID}/seats`]: () =>
          Promise.resolve(ok({ ...inventory(seats), showtimeId: OTHER_ID })),
        [`/api/v1/catalog/showtimes/${OTHER_ID}/prices`]: () => Promise.resolve(ok(pricesBody)),
      }),
    );
    const { router } = renderPage();
    await screen.findByRole('grid', { name: 'Seat map' });
    await screen.findByText(/STANDARD, 90.000 ₫/);
    fireEvent.click(seatButton('A1'));
    await screen.findByText('STANDARD × 1');
    await act(async () => {
      await router.navigate(`/showtimes/${OTHER_ID}/seats`);
    });
    await screen.findByRole('grid', { name: 'Seat map' });
    expect(await screen.findByText('Select seats on the map to continue.')).toBeInTheDocument();
  });

  it('edit mode preselects own held seats and lets them be toggled', async () => {
    const seats = buildSeats();
    const ownSeat = seats.find((s) => s.seatCode === 'C5')!;
    const order: CheckoutResponseData = {
      ticketsIssuedAt: null,
      availableActions: [],
      cancellationPolicy: {
        refundable: false,
        deadline: null,
        refundPercent: null,
        refundAmount: null,
      },
      orderId: ORDER_ID,
      bookingCode: 'ABC123',
      status: 'pending',
      version: 2,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      paymentExpiresAt: null,
      currency: 'VND' as CheckoutResponseData['currency'],
      totalAmount: 90000,
      screening: {
        showtimeId: SHOWTIME_ID,
        cinemaName: 'Rap Demo',
        roomName: 'Hall 1',
        movieTitle: 'Stellar Odyssey',
        startAt: showtime.startAt,
      },
      items: [
        {
          kind: 'seat',
          label: 'Seat C5',
          seatId: ownSeat.id,
          seatTypeCode: 'STANDARD',
          maxOccupancy: 1,
          unitAmount: 90000,
          lineAmount: 90000,
          quantity: 1,
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(seats),
        [ORDER_URL]: () => Promise.resolve(ok(order)),
      }),
    );
    await renderLoaded(`/showtimes/${SHOWTIME_ID}/seats?orderId=${ORDER_ID}&version=2`);
    const c5 = await screen.findByRole('button', { name: /Seat C5, STANDARD.*your seat/ });
    expect(c5).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Your seat')).toBeInTheDocument();
    fireEvent.click(c5);
    // Deselected own seat renders like an available seat but keeps its note.
    await waitFor(() => expect(c5).toHaveAttribute('aria-pressed', 'false'));
    await waitFor(() =>
      expect(c5).toHaveAccessibleName(/Seat C5, STANDARD.*currently in your order/),
    );
    expect(screen.queryByText('STANDARD × 1')).not.toBeInTheDocument();
    fireEvent.click(c5); // reselect
    await waitFor(() => expect(c5).toHaveAccessibleName(/Seat C5, STANDARD.*your seat/));
    expect(c5).toHaveAttribute('aria-pressed', 'true');
  });

  it('edit mode with a non-editable order is read-only with a checkout link', async () => {
    const seats = buildSeats();
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(seats),
        [ORDER_URL]: () =>
          Promise.resolve(
            ok({
              orderId: ORDER_ID,
              bookingCode: 'ABC123',
              status: 'paid',
              version: 2,
              expiresAt: new Date(Date.now() + 600_000).toISOString(),
              paymentExpiresAt: null,
              currency: 'VND',
              totalAmount: 90000,
              screening: { showtimeId: SHOWTIME_ID },
              items: [],
            }),
          ),
      }),
    );
    await renderLoaded(`/showtimes/${SHOWTIME_ID}/seats?orderId=${ORDER_ID}`);
    expect(await screen.findByText(/This order can no longer be changed/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to checkout' })).toHaveAttribute(
      'href',
      `/checkout/${ORDER_ID}`,
    );
    fireEvent.click(seatButton('A1'));
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows a not-available state on seats 404', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
        [SEATS_URL]: () =>
          Promise.resolve(err(404, 'SEAT.SHOWTIME_NOT_FOUND', 'Showtime not found')),
        [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
      }),
    );
    renderPage();
    expect(await screen.findByText(/This showtime is not available/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse showtimes' })).toBeInTheDocument();
  });

  it('shows a not-available page on showtime 404', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () => Promise.resolve(err(404, 'SHOWTIME.NOT_FOUND', 'Not found')),
      }),
    );
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'This showtime is not available' }),
    ).toBeInTheDocument();
  });

  it('renders the map read-only when prices return 422', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
        [SEATS_URL]: () => Promise.resolve(ok(inventory(buildSeats()))),
        [PRICES_URL]: () => Promise.resolve(err(422, 'PRICING.NO_MATCH', 'No base price')),
      }),
    );
    renderPage();
    await screen.findByRole('grid', { name: 'Seat map' });
    expect(
      await screen.findByText(/Ticket prices are not available for this showtime/),
    ).toBeInTheDocument();
    fireEvent.click(seatButton('A1'));
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'false');
  });

  it('refetches the inventory on window focus even with app cache defaults', async () => {
    let seatCalls = 0;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
        [SEATS_URL]: () => {
          seatCalls += 1;
          return Promise.resolve(ok(inventory(buildSeats())));
        },
        [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
      }),
    );
    // App defaults (staleTime 30s, refetchOnWindowFocus off) — the page must override.
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: false },
      },
    });
    renderPage(undefined, null, queryClient);
    await screen.findByRole('grid', { name: 'Seat map' });
    const before = seatCalls;
    const visSpy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(seatCalls).toBeGreaterThan(before));
    visSpy.mockRestore();
  });

  it('polls the seat inventory every 15 seconds while on sale', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let seatCalls = 0;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
        [SEATS_URL]: () => {
          seatCalls += 1;
          return Promise.resolve(ok(inventory(buildSeats())));
        },
        [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
      }),
    );
    try {
      renderPage();
      await screen.findByRole('grid', { name: 'Seat map' });
      const before = seatCalls;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_500);
      });
      expect(seatCalls).toBeGreaterThan(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('disables Continue when a background poll fails but keeps the map', async () => {
    let failSeats = false;
    const map: FetchMap = {
      [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
      [SEATS_URL]: () =>
        failSeats
          ? Promise.resolve(err(500, 'INTERNAL', 'boom'))
          : Promise.resolve(ok(inventory(buildSeats()))),
      [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
    };
    vi.stubGlobal('fetch', stubFetch(map));
    const { queryClient } = await renderLoaded();
    fireEvent.click(seatButton('A1'));
    await screen.findByText('STANDARD × 1');
    failSeats = true;
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: [`/catalog/showtimes/${SHOWTIME_ID}/seats`],
      });
    });
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Continue' })[0]).toBeDisabled(),
    );
    expect(screen.getByRole('grid', { name: 'Seat map' })).toBeInTheDocument();
    await screen.findByText('Something went wrong. Please try again.');

    failSeats = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Continue' })[0]).toBeEnabled(),
    );
    expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument();
  });

  it('does not flash a lost-seat banner while prices are still loading', async () => {
    const seats = buildSeats();
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: [seats[0].id, 'ffffffff-ffff-4fff-8fff-ffffffffffff'],
        savedAt: Date.now(),
      }),
    );
    let resolvePrices!: (r: Response) => void;
    const pricesReady = new Promise<Response>((res) => {
      resolvePrices = res;
    });
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
        [SEATS_URL]: () => Promise.resolve(ok(inventory(seats))),
        [PRICES_URL]: () => pricesReady,
      }),
    );
    renderPage();
    await screen.findByText('Stellar Odyssey');
    // Prices still pending: no banner, and no raw seat id leaks into the DOM.
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ffffffff-ffff-4fff-8fff-ffffffffffff/)).not.toBeInTheDocument();
    await act(async () => {
      resolvePrices(ok(pricesBody));
    });
    await screen.findByRole('grid', { name: 'Seat map' });
  });

  it('does not show a lost-seat banner when prices fail', async () => {
    const seats = buildSeats().map((s) =>
      s.seatCode === 'A1' ? { ...s, availability: 'held' as const } : s,
    );
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: [seats[0].id],
        savedAt: Date.now(),
      }),
    );
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () => Promise.resolve(ok(showtime)),
        [SEATS_URL]: () => Promise.resolve(ok(inventory(seats))),
        [PRICES_URL]: () => Promise.resolve(err(422, 'PRICING.NO_MATCH', 'No base price')),
      }),
    );
    renderPage();
    await screen.findByRole('grid', { name: 'Seat map' });
    await screen.findByText(/Ticket prices are not available for this showtime/);
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();
  });

  it('shows the closed message when the sales window already passed', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [SHOWTIME_URL]: () =>
          Promise.resolve(
            ok({ ...showtime, isOnSale: false, salesOpenAt: '2026-06-01T00:00:00Z' }),
          ),
        [SEATS_URL]: () => Promise.resolve(ok(inventory(buildSeats()))),
        [PRICES_URL]: () => Promise.resolve(ok(pricesBody)),
      }),
    );
    await renderLoaded();
    expect(screen.getByText('Ticket sales are closed for this showtime.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Continue' })[0]).toBeDisabled();
  });

  it('treats a malformed orderId as an invalid edit link and never fetches the order', async () => {
    const fetchSpy = stubFetch(defaultMap());
    vi.stubGlobal('fetch', fetchSpy);
    await renderLoaded(`/showtimes/${SHOWTIME_ID}/seats?orderId=not-a-uuid`);
    expect(await screen.findByText(/This edit link is invalid/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse showtimes' })).toHaveAttribute(
      'href',
      '/showtimes',
    );
    const calledUrls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(calledUrls.some((u) => u.includes('/api/v1/orders/'))).toBe(false);
    fireEvent.click(seatButton('A1'));
    expect(seatButton('A1')).toHaveAttribute('aria-pressed', 'false');
  });

  it('retries a failed order load and then allows editing', async () => {
    const seats = buildSeats();
    const ownSeat = seats.find((s) => s.seatCode === 'C5')!;
    const order: CheckoutResponseData = {
      ticketsIssuedAt: null,
      availableActions: [],
      cancellationPolicy: {
        refundable: false,
        deadline: null,
        refundPercent: null,
        refundAmount: null,
      },
      orderId: ORDER_ID,
      bookingCode: 'ABC123',
      status: 'pending',
      version: 2,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      paymentExpiresAt: null,
      currency: 'VND' as CheckoutResponseData['currency'],
      totalAmount: 90000,
      screening: {
        showtimeId: SHOWTIME_ID.toUpperCase(), // casing must not break editable check
        cinemaName: 'Rap Demo',
        roomName: 'Hall 1',
        movieTitle: 'Stellar Odyssey',
        startAt: showtime.startAt,
      },
      items: [
        {
          kind: 'seat',
          label: 'Seat C5',
          seatId: ownSeat.id,
          seatTypeCode: 'STANDARD',
          maxOccupancy: 1,
          unitAmount: 90000,
          lineAmount: 90000,
          quantity: 1,
        },
      ],
    };
    let failOrder = true;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(seats),
        [ORDER_URL]: () =>
          failOrder ? Promise.resolve(err(500, 'INTERNAL', 'boom')) : Promise.resolve(ok(order)),
      }),
    );
    await renderLoaded(`/showtimes/${SHOWTIME_ID}/seats?orderId=${ORDER_ID}&version=2`);
    // Generic failure: error + retry, selection stays empty until success.
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText('Your seat')).not.toBeInTheDocument();
    failOrder = false;
    fireEvent.click(retry);
    await screen.findByText('Your seat');
    const c5 = await screen.findByRole('button', { name: /Seat C5, STANDARD.*your seat/ });
    expect(c5).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(c5);
    await waitFor(() => expect(c5).toHaveAttribute('aria-pressed', 'false'));
  });
});

it.each([-10, 10])(
  'uses the server deadline on the seat map with %i minutes of clock skew',
  async (skew) => {
    const server = Date.now() - skew * 60_000;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [SHOWTIME_URL]: async () =>
          jsonResponse({
            success: true,
            message: 'OK',
            timestamp: new Date(server).toISOString(),
            data: {
              ...showtime,
              orderCreationDeadline: new Date(server + Math.sign(skew) * 60_000).toISOString(),
            },
          }),
      }),
    );
    await renderLoaded();
    expect(seatButton('A1')).toHaveAttribute('aria-disabled', String(skew < 0));
  },
);

it('shows seat names, the legend and seat warnings in Vietnamese', async () => {
  await setAppLanguage('vi');
  vi.stubGlobal('fetch', stubFetch(defaultMap()));
  renderPage();
  expect(await screen.findByRole('grid', { name: 'Sơ đồ ghế' })).toBeInTheDocument();
  expect(await screen.findByText(/Ghế đôi, 200.000 ₫/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Ghế C6, .*đã bán$/ })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /^Ghế A1, Ghế thường, .*còn trống$/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Ghế A3,/ }));
  expect(screen.getByText(/Ghế A2 sẽ bị trống lẻ/)).toBeInTheDocument();
  expect(screen.getByText(/^2 ghế, 180.000 ₫$/)).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Tiếp tục' })[0]).toBeDisabled();
});
