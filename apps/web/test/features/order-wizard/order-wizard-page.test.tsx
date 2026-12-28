import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, Route, RouterProvider, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CheckoutResponseData,
  PublicCinemaConcession,
  ScreeningSeat,
  ScreeningSeatInventory,
  ShowtimePublic,
} from '@/api/generated/model';
import { useSession } from '@/features/auth/session';
import { BookingLayout } from '@/features/booking/booking-context';
import { OrderWizardPage } from '@/features/order-wizard/order-wizard-page';
import { setAppLanguage } from '@/i18n';
import { createTestQueryClient } from '../../render';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const SHOWTIME_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORDER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OPEN_ORDER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CINEMA_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SHOWTIME_URL = `/api/v1/catalog/showtimes/${SHOWTIME_ID}`;
const SEATS_URL = `${SHOWTIME_URL}/seats`;
const PRICES_URL = `${SHOWTIME_URL}/prices`;
const CONCESSIONS_URL = `/api/v1/catalog/cinemas/${CINEMA_ID}/concessions`;
const ORDERS_URL = '/api/v1/orders';
const GUEST_URL = `${ORDERS_URL}/guest-session`;
const ORDER_URL = `${ORDERS_URL}/${ORDER_ID}`;

const showtime: ShowtimePublic = {
  id: SHOWTIME_ID,
  showDate: '2026-06-15',
  startAt: '2026-06-15T12:00:00Z',
  endAt: '2026-06-15T14:00:00Z',
  salesOpenAt: '2026-06-01T00:00:00Z',
  salesCloseAt: new Date(Date.now() + 3_600_000).toISOString(),
  orderCreationDeadline: new Date(Date.now() + 3_000_000).toISOString(),
  isOnSale: true,
  phase: 'on_sale' as ShowtimePublic['phase'],
  cinema: { id: CINEMA_ID, name: 'Rap Demo', slug: 'rap-demo', province: 'HCMC' },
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
  return [...[0, 1, 2, 3, 4, 5].map((x) => seat(x, 0)), ...[0, 1, 2, 3].map((x) => seat(x, 1))];
}

const inventory = (seats: ScreeningSeat[]): ScreeningSeatInventory => ({
  showtimeId: SHOWTIME_ID,
  layoutId: 'layout-1',
  version: 3,
  gridRows: 2,
  gridCols: 6,
  capacity: 10,
  seats,
});

const pricesBody = {
  showtimeId: SHOWTIME_ID,
  currency: 'VND',
  prices: [{ seatTypeCode: 'STANDARD', amount: 90000, maxOccupancy: 1 }],
};

const CONC_POPCORN = '10000000-0000-4000-8000-0000000000a1';
const CONC_COLA = '10000000-0000-4000-8000-0000000000b2';
const CONC_TISSUE = '10000000-0000-4000-8000-0000000000c3';
const CONC_COMBO = '10000000-0000-4000-8000-0000000000d4';

const concessions: PublicCinemaConcession[] = [
  {
    id: CONC_POPCORN,
    type: 'food',
    code: 'POP',
    name: 'Popcorn Large',
    description: 'Buttery',
    imageUrl: null,
    effectivePrice: 50000,
  },
  {
    id: CONC_COLA,
    type: 'drink',
    code: 'COLA',
    name: 'Cola',
    description: null,
    imageUrl: null,
    effectivePrice: 30000,
  },
  {
    id: CONC_TISSUE,
    type: 'food',
    code: 'TIS',
    name: 'Wet Tissues',
    description: null,
    imageUrl: null,
    effectivePrice: 0,
  },
  {
    id: CONC_COMBO,
    type: 'combo',
    code: 'CMB',
    name: 'Duo Combo',
    description: 'Popcorn + 2 drinks',
    imageUrl: null,
    effectivePrice: 90000,
  },
];

const page = (items: PublicCinemaConcession[] = concessions) => ({
  success: true,
  data: items,
  meta: { page: 1, limit: 100, total: items.length },
  message: 'OK',
  timestamp: 'x',
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const ok = (data: unknown) => jsonResponse({ success: true, data, message: 'OK' });
const err = (status: number, code: string, message: string, errors?: unknown[]) =>
  jsonResponse({ success: false, code, message, errors }, status);

type Call = { method: string; path: string; body?: unknown; headers: Headers };
const calls: Call[] = [];

type Handler = (init?: RequestInit) => Promise<Response> | Response;
type FetchMap = Record<string, Handler>;

function stubFetch(map: FetchMap) {
  return vi.fn().mockImplementation((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { pathname } = new URL(url, 'http://localhost');
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    for (const [key, handler] of Object.entries(map).sort((a, b) => b[0].length - a[0].length)) {
      const [keyMethod, keyPath] = key.includes(' ') ? key.split(' ') : ['GET', key];
      if (method === keyMethod && (pathname === keyPath || pathname.startsWith(`${keyPath}/`))) {
        calls.push({ method, path: pathname, body, headers: new Headers(init?.headers) });
        return handler(init);
      }
    }
    return Promise.reject(new Error(`Unexpected fetch: ${method} ${url}`));
  });
}

const receipt = (overrides: Record<string, unknown> = {}) => ({
  orderId: ORDER_ID,
  bookingCode: 'ABC123',
  version: 1,
  status: 'pending',
  totalAmount: 140000,
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  ...overrides,
});

const defaultMap = (seats = buildSeats()): FetchMap => ({
  [SHOWTIME_URL]: () => ok(showtime),
  [SEATS_URL]: () => ok(inventory(seats)),
  [PRICES_URL]: () => ok(pricesBody),
  [CONCESSIONS_URL]: () => jsonResponse(page()),
  [`POST ${ORDERS_URL}`]: () =>
    jsonResponse({ success: true, data: receipt(), message: 'OK' }, 201),
  [`POST ${GUEST_URL}`]: () => new Response(null, { status: 204 }),
});

const orderCheckout = (overrides: Partial<CheckoutResponseData> = {}): CheckoutResponseData => ({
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
  version: 3,
  expiresAt: new Date(Date.now() + 900_000).toISOString(),
  paymentExpiresAt: null,
  currency: 'VND',
  totalAmount: 280000,
  screening: {
    showtimeId: SHOWTIME_ID,
    cinemaName: 'Rap Demo',
    roomName: 'Hall 1',
    movieTitle: 'Stellar Odyssey',
    startAt: '2026-06-15T12:00:00Z',
  },
  items: [
    {
      kind: 'seat',
      label: 'B1',
      unitAmount: 90000,
      lineAmount: 90000,
      seatId: 'b1-seat-id',
      quantity: 1,
      seatTypeCode: 'STANDARD',
      maxOccupancy: 1,
    },
    {
      kind: 'concession',
      label: 'Popcorn Large',
      unitAmount: 50000,
      lineAmount: 100000,
      concessionId: CONC_POPCORN,
      quantity: 2,
    },
  ],
  ...overrides,
});

function renderPage(
  url = `/showtimes/${SHOWTIME_ID}/concessions`,
  state?: unknown,
  queryClient = createTestQueryClient(),
) {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <Routes>
            <Route element={<BookingLayout />}>
              <Route path="/showtimes/:id/concessions" element={<OrderWizardPage />} />
            </Route>
            <Route path="/checkout/:orderId" element={<div>checkout stub</div>} />
          </Routes>
        ),
      },
    ],
    { initialEntries: [{ pathname: url, state }] },
  );
  return {
    router,
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  };
}

const guestSession = () =>
  useSessionMock.mockReturnValue({ user: null, status: 'unauthenticated' });

const customerSession = () =>
  useSessionMock.mockReturnValue({
    user: {
      id: 'u1',
      email: 'demo-customer@cinema.local',
      fullName: 'Demo Customer',
      phone: null,
      dateOfBirth: null,
      role: 'customer',
      cinemaId: null,
      emailVerified: true,
      createdAt: 'x',
    },
    status: 'authenticated',
  });

async function renderLoaded(
  seatIds = ['00000000-0000-4000-8000-000000000001'],
  state?: Record<string, unknown>,
) {
  renderPage(undefined, { seatIds, ...state });
  await screen.findByText('Add concessions');
  await screen.findByText('Popcorn Large');
}

function fillContact(name = 'Guest One', email = 'guest@example.com') {
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  calls.length = 0;
  guestSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OrderWizardPage', () => {
  it('blocks a new booking during the final ten minutes even if the screening is on sale', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [SHOWTIME_URL]: () => ok({ ...showtime, orderCreationDeadline: new Date(0).toISOString() }),
      }),
    );
    await renderLoaded();
    fillContact();
    expect(screen.getByText('Online booking has closed for this showtime.')).toBeInTheDocument();
    for (const button of screen.getAllByRole('button', { name: 'Create order' }))
      expect(button).toBeDisabled();
  });
  it('asks to select seats when there is no draft or router state', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage();
    expect(await screen.findByText('Select your seats first')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Select seats' })).toHaveAttribute(
      'href',
      `/showtimes/${SHOWTIME_ID}/seats`,
    );
  });

  it('creates a guest order: guest-session once, POST with Idempotency-Key, navigates to checkout', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Add one Popcorn Large' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add one Cola' }));
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('checkout stub');

    const guest = calls.find((c) => c.path === '/api/v1/orders/guest-session');
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/orders');
    expect(guest).toBeTruthy();
    expect(posts).toHaveLength(1);
    expect(posts[0].headers.get('Idempotency-Key')).toBeTruthy();
    expect(posts[0].body).toMatchObject({
      showtimeId: SHOWTIME_ID,
      concessions: [
        { concessionId: CONC_POPCORN, quantity: 1 },
        { concessionId: CONC_COLA, quantity: 1 },
      ],
      contact: { name: 'Guest One', email: 'guest@example.com' },
    });
    expect(sessionStorage.getItem(`booking-draft:${SHOWTIME_ID}`)).toBeNull();
  });

  it('submits an order with no concessions', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('checkout stub');
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/v1/orders');
    expect(post?.body).toMatchObject({ concessions: [] });
  });

  it('shows Free for a zero-price item and includes it in the payload', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    expect(screen.getByText('Free')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add one Wet Tissues' }));
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('checkout stub');
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/v1/orders');
    expect(post?.body).toMatchObject({
      concessions: [{ concessionId: CONC_TISSUE, quantity: 1 }],
    });
  });

  it('caps concessions at 20 portions', async () => {
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: ['00000000-0000-4000-8000-000000000001'],
        concessions: [{ concessionId: CONC_POPCORN, quantity: 19 }],
        savedAt: Date.now(),
      }),
    );
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    const add = screen.getByRole('button', { name: 'Add one Popcorn Large' });
    fireEvent.click(add); // 19 -> 20, allowed
    expect(await screen.findByLabelText('Popcorn Large quantity')).toHaveTextContent('20');
    // at the cap the + button is disabled and the hint explains why
    expect(add).toBeDisabled();
    expect(await screen.findByText('Up to 20 concession items per order.')).toBeInTheDocument();
  });

  it('allows exactly 20 portions split across items and blocks the 21st', async () => {
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: ['00000000-0000-4000-8000-000000000001'],
        concessions: [{ concessionId: CONC_POPCORN, quantity: 10 }],
        savedAt: Date.now(),
      }),
    );
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    const addCola = screen.getByRole('button', { name: 'Add one Cola' });
    for (let i = 0; i < 10; i += 1) fireEvent.click(addCola);
    expect(await screen.findByLabelText('Cola quantity')).toHaveTextContent('10');
    expect(addCola).toBeDisabled(); // 10 + 10 = 20 portions
    expect(await screen.findByText('Up to 20 concession items per order.')).toBeInTheDocument();
  });

  it('keeps submit disabled while the session is loading', async () => {
    useSessionMock.mockReturnValue({ user: null, status: 'loading' });
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    fillContact();
    expect(screen.getAllByRole('button', { name: 'Create order' })[0]).toBeDisabled();
  });

  it('does not start a guest session for a signed-in customer on GUEST_SESSION_REQUIRED', async () => {
    customerSession();
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`POST ${ORDERS_URL}`]: () =>
          err(401, 'ORDER.GUEST_SESSION_REQUIRED', 'Guest session required'),
      }),
    );
    await renderLoaded();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    expect(await screen.findByText('Your session expired. Please try again.')).toBeInTheDocument();
    expect(calls.filter((c) => c.path === GUEST_URL)).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST' && c.path === ORDERS_URL)).toHaveLength(1);
  });

  it('validates the payload before starting a guest session', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    fillContact('Guest One', 'not-an-email');
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    expect(await screen.findByText('Check the highlighted contact fields.')).toBeInTheDocument();
    expect(calls.filter((c) => c.path === GUEST_URL)).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST' && c.path === ORDERS_URL)).toHaveLength(0);
  });

  it('stops paging concessions when a page comes back empty', async () => {
    let pageCalls = 0;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [CONCESSIONS_URL]: () => {
          pageCalls += 1;
          const first = pageCalls === 1;
          return jsonResponse({
            success: true,
            data: first ? concessions : [],
            meta: { page: pageCalls, limit: 100, total: 150 },
            message: 'OK',
            timestamp: 'x',
          });
        },
      }),
    );
    renderPage(undefined, { seatIds: ['00000000-0000-4000-8000-000000000001'] });
    await screen.findByText('Popcorn Large');
    await waitFor(() => expect(pageCalls).toBe(2));
    expect(calls.filter((c) => c.path === CONCESSIONS_URL)).toHaveLength(2);
  });

  it('ignores draft concessions and contact when the draft belongs to another flow', async () => {
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: ['00000000-0000-4000-8000-000000000001'],
        orderId: ORDER_ID,
        concessions: [{ concessionId: CONC_COMBO, quantity: 2 }],
        contact: { name: 'Saved Name', email: 'saved@example.com' },
        savedAt: Date.now(),
      }),
    );
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    expect(await screen.findByLabelText('Duo Combo quantity')).toHaveTextContent('0');
    expect(screen.getByLabelText('Full name')).toHaveValue('');
    expect(screen.getByLabelText('Email')).toHaveValue('');
  });

  it('prefers the saved draft over stale router state on reload', async () => {
    const seats = buildSeats();
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: [seats[0].id],
        savedAt: Date.now(),
      }),
    );
    vi.stubGlobal('fetch', stubFetch(defaultMap(seats)));
    renderPage(undefined, { seatIds: [seats[0].id, seats[1].id] });
    await screen.findByText('Popcorn Large');
    expect(await screen.findByText('STANDARD × 1')).toBeInTheDocument();
  });

  it('does not show the lost-seat banner while prices are still loading', async () => {
    const seats = buildSeats();
    seats[0].availability = 'held';
    let resolvePrices!: (r: Response) => void;
    const pricesReady = new Promise<Response>((res) => {
      resolvePrices = res;
    });
    vi.stubGlobal('fetch', stubFetch({ ...defaultMap(seats), [PRICES_URL]: () => pricesReady }));
    renderPage(undefined, { seatIds: [seats[0].id, seats[1].id] });
    await screen.findByText('Popcorn Large');
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();
    expect(screen.queryByText(seats[0].id)).not.toBeInTheDocument();
    await act(async () => {
      resolvePrices(ok(pricesBody));
    });
    expect(await screen.findByText(/Seat A1 is no longer available/)).toBeInTheDocument();
  });

  it('shows Try again and blocks submit when the seat inventory fails', async () => {
    let seatsOk = false;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [SEATS_URL]: () => (seatsOk ? ok(inventory(buildSeats())) : err(500, 'INTERNAL', 'boom')),
      }),
    );
    await renderLoaded();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    fillContact();
    expect(screen.getAllByRole('button', { name: 'Create order' })[0]).toBeDisabled();

    seatsOk = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Create order' })[0]).toBeEnabled(),
    );
  });

  it('shows a specific message and blocks submit when prices return 422', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [PRICES_URL]: () => err(422, 'PRICING.NO_MATCH', 'No matching price'),
      }),
    );
    await renderLoaded();
    expect(
      await screen.findByText('Ticket prices are not available for this showtime.'),
    ).toBeInTheDocument();
    fillContact();
    expect(screen.getAllByRole('button', { name: 'Create order' })[0]).toBeDisabled();
    expect(screen.queryByText(/no longer available/)).not.toBeInTheDocument();
  });

  it('prefills contact for signed-in customers', async () => {
    customerSession();
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    expect(await screen.findByLabelText('Full name')).toHaveValue('Demo Customer');
    expect(screen.getByLabelText('Email')).toHaveValue('demo-customer@cinema.local');
    expect(calls.some((c) => c.path === '/api/v1/orders/guest-session')).toBe(false);
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('checkout stub');
    expect(calls.some((c) => c.path === '/api/v1/orders/guest-session')).toBe(false);
  });

  it('retries a network failure with the same idempotency key', async () => {
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`POST ${ORDERS_URL}`]: () => {
          attempt += 1;
          if (attempt === 1) return Promise.reject(new TypeError('network down'));
          return jsonResponse({ success: true, data: receipt(), message: 'OK' }, 201);
        },
      }),
    );
    await renderLoaded();
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('Cannot reach the server. Check your connection and try again.');
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('checkout stub');
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/orders');
    expect(posts).toHaveLength(2);
    expect(posts[0].headers.get('Idempotency-Key')).toBe(posts[1].headers.get('Idempotency-Key'));
  });

  it('stores the idempotency key before the request is sent', async () => {
    let storedKey: string | undefined;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`POST ${ORDERS_URL}`]: () => {
          const draft = JSON.parse(sessionStorage.getItem(`booking-draft:${SHOWTIME_ID}`)!);
          storedKey = draft.idempotency.key;
          return jsonResponse({ success: true, data: receipt(), message: 'OK' }, 201);
        },
      }),
    );
    await renderLoaded();
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('checkout stub');
    const post = calls.find((c) => c.method === 'POST' && c.path === ORDERS_URL);
    expect(post?.headers.get('Idempotency-Key')).toBe(storedKey);
  });

  it('recovers a lost response after reload when the requested seat now looks held', async () => {
    const seats = buildSeats();
    let sent = false;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [SHOWTIME_URL]: () =>
          ok(sent ? { ...showtime, orderCreationDeadline: new Date(0).toISOString() } : showtime),
        [SEATS_URL]: () => ok(inventory(seats)),
        [`POST ${ORDERS_URL}`]: () => {
          if (sent) return jsonResponse({ success: true, data: receipt(), message: 'OK' }, 201);
          sent = true;
          return Promise.reject(new TypeError('network down'));
        },
      }),
    );
    const first = renderPage(undefined, { seatIds: [seats[0].id] });
    await screen.findByText('Popcorn Large');
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('Cannot reach the server. Check your connection and try again.');
    first.unmount();
    seats[0].availability = 'held';
    renderPage(undefined, { seatIds: [seats[0].id] });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Recover order' }))[0]);
    await screen.findByText('checkout stub');
    const posts = calls.filter((c) => c.method === 'POST' && c.path === ORDERS_URL);
    expect(posts).toHaveLength(2);
    expect(posts[1].headers.get('Idempotency-Key')).toEqual(
      posts[0].headers.get('Idempotency-Key'),
    );
  });

  it('counts unavailable seats missing from inventory without displaying their IDs', async () => {
    const missing = [
      '00000000-0000-4000-8000-000000000098',
      '00000000-0000-4000-8000-000000000099',
    ];
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`POST ${ORDERS_URL}`]: () =>
          err(
            409,
            'ORDER.SEAT_UNAVAILABLE',
            'Unavailable',
            missing.map((resourceId) => ({ field: 'seatIds', resourceId, message: 'Unavailable' })),
          ),
      }),
    );
    await renderLoaded();
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText(/2 seats are no longer available/);
    expect(document.body.textContent).not.toMatch(/unknown|00000000-0000/i);
  });

  it('handles SEAT_UNAVAILABLE: keeps concessions/contact, removes the seat, lists its code', async () => {
    const seats = buildSeats();
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(seats),
        [`POST ${ORDERS_URL}`]: () =>
          err(409, 'ORDER.SEAT_UNAVAILABLE', 'Selected seats are no longer available', [
            { field: 'seatIds', resourceId: seats[0].id, message: 'Seat unavailable' },
          ]),
      }),
    );
    await renderLoaded([seats[0].id, seats[1].id]);
    fireEvent.click(screen.getByRole('button', { name: 'Add one Popcorn Large' }));
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    expect(
      await screen.findByText(/Seat A1 is no longer available and was removed from your selection/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Full name')).toHaveValue('Guest One');
    expect(screen.getByLabelText('Popcorn Large quantity')).toHaveTextContent('1');
    const draft = JSON.parse(sessionStorage.getItem(`booking-draft:${SHOWTIME_ID}`)!);
    expect(draft.seatIds).toEqual([seats[1].id]);
    expect(screen.getAllByRole('link', { name: 'Change seats' }).length).toBeGreaterThan(0);
  });

  it('refreshes inventory instead of recovering a rejected order when seat IDs are absent', async () => {
    const seats = buildSeats();
    let conflict = false;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(seats),
        [SEATS_URL]: () =>
          ok(
            inventory(
              seats.map((seat, index) =>
                conflict && !index ? { ...seat, availability: 'held' } : seat,
              ),
            ),
          ),
        [`POST ${ORDERS_URL}`]: () => {
          conflict = true;
          return err(409, 'ORDER.SEAT_UNAVAILABLE', 'Unavailable');
        },
      }),
    );
    await renderLoaded([seats[0].id]);
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText(/Seat A1 is no longer available/);
    expect(screen.queryByRole('button', { name: 'Recover order' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Create order' })[0]).toBeDisabled();
    expect(screen.getByLabelText('Full name')).toHaveValue('Guest One');
  });

  it('handles ALREADY_OPEN with a continue link and never cancels the other order', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`POST ${ORDERS_URL}`]: () =>
          err(409, 'ORDER.ALREADY_OPEN', 'An open order already exists', [
            { field: 'orderId', resourceId: OPEN_ORDER_ID, message: 'Open order' },
          ]),
      }),
    );
    await renderLoaded();
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    expect(
      await screen.findByText('You already have an open order for this showtime.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue that order' })).toHaveAttribute(
      'href',
      `/checkout/${OPEN_ORDER_ID}`,
    );
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('auto-retries once with a fresh guest session on GUEST_SESSION_REQUIRED', async () => {
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`POST ${ORDERS_URL}`]: () => {
          attempt += 1;
          if (attempt === 1) {
            return err(401, 'ORDER.GUEST_SESSION_REQUIRED', 'Guest session required');
          }
          return jsonResponse({ success: true, data: receipt(), message: 'OK' }, 201);
        },
      }),
    );
    await renderLoaded();
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText('checkout stub');
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/v1/orders');
    expect(posts).toHaveLength(2);
    expect(posts[0].headers.get('Idempotency-Key')).toBe(posts[1].headers.get('Idempotency-Key'));
    expect(calls.filter((c) => c.path === '/api/v1/orders/guest-session')).toHaveLength(2);
  });

  it('handles CONCESSION_UNAVAILABLE by removing the item', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`POST ${ORDERS_URL}`]: () =>
          err(422, 'ORDER.CONCESSION_UNAVAILABLE', 'Product unavailable at this cinema', [
            { field: 'concessions', resourceId: CONC_COLA, message: 'Product unavailable' },
          ]),
      }),
    );
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: 'Add one Cola' }));
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    expect(await screen.findByText(/Cola is no longer available/)).toBeInTheDocument();
    expect(screen.getByText('No longer available')).toBeInTheDocument();
    // removed from the summary
    expect(screen.queryByText(/Cola ×/)).not.toBeInTheDocument();
  });

  it('blocks staff accounts', async () => {
    useSessionMock.mockReturnValue({
      user: {
        id: 'u2',
        email: 'staff@cinema.local',
        fullName: 'Staff',
        phone: null,
        dateOfBirth: null,
        role: 'staff',
        cinemaId: CINEMA_ID,
        emailVerified: true,
        createdAt: 'x',
      },
      status: 'authenticated',
    });
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage(undefined, { seatIds: ['00000000-0000-4000-8000-000000000001'] });
    expect(
      await screen.findByText("Staff accounts can't book online. Sign out to book as a guest."),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create order' })).not.toBeInTheDocument();
  });

  it('restores concessions and contact from the draft', async () => {
    sessionStorage.setItem(
      `booking-draft:${SHOWTIME_ID}`,
      JSON.stringify({
        showtimeId: SHOWTIME_ID,
        seatIds: ['00000000-0000-4000-8000-000000000001'],
        concessions: [{ concessionId: CONC_COMBO, quantity: 2 }],
        contact: { name: 'Saved Name', email: 'saved@example.com' },
        savedAt: Date.now(),
      }),
    );
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    expect(await screen.findByLabelText('Duo Combo quantity')).toHaveTextContent('2');
    expect(screen.getByLabelText('Full name')).toHaveValue('Saved Name');
    expect(screen.getByLabelText('Email')).toHaveValue('saved@example.com');
  });
});

describe('OrderWizardPage edit mode', () => {
  const editSeats = () => {
    const seats = buildSeats();
    const own = seats.find((s) => s.seatCode === 'B1')!;
    own.availability = 'held';
    return { seats, ownId: own.id };
  };

  const editMap = (order: CheckoutResponseData, seats: ScreeningSeat[]): FetchMap => ({
    [SHOWTIME_URL]: () => ok(showtime),
    [SEATS_URL]: () => ok(inventory(seats)),
    [PRICES_URL]: () => ok(pricesBody),
    [CONCESSIONS_URL]: () => jsonResponse(page()),
    [ORDER_URL]: () => ok(order),
    [`PATCH ${ORDER_URL}`]: () => ok(orderCheckout({ version: 4 })),
  });

  it('prefills seats and concessions, sends one PATCH with the server version and no contact', async () => {
    const { seats, ownId } = editSeats();
    const order = orderCheckout({
      items: [
        {
          kind: 'seat',
          label: 'B1',
          unitAmount: 90000,
          lineAmount: 90000,
          seatId: ownId,
          quantity: 1,
          seatTypeCode: 'STANDARD',
          maxOccupancy: 1,
        },
        {
          kind: 'concession',
          label: 'Popcorn Large',
          unitAmount: 50000,
          lineAmount: 100000,
          concessionId: CONC_POPCORN,
          quantity: 2,
        },
      ],
    });
    vi.stubGlobal('fetch', stubFetch(editMap(order, seats)));
    renderPage(undefined, { seatIds: [ownId], orderId: ORDER_ID, version: 1 });
    await screen.findByText('Popcorn Large');
    await waitFor(() =>
      expect(screen.getByLabelText('Popcorn Large quantity')).toHaveTextContent('2'),
    );
    expect(screen.getByText('Keep current contact details')).toBeInTheDocument();
    expect(screen.queryByLabelText('Full name')).not.toBeInTheDocument();

    // Steppers never send requests.
    calls.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Add one Cola' }));
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);

    fireEvent.click(screen.getAllByRole('button', { name: 'Save changes' })[0]);
    await screen.findByText('checkout stub');
    const patches = calls.filter((c) => c.method === 'PATCH' && c.path === ORDER_URL);
    expect(patches).toHaveLength(1);
    expect(patches[0].body).toMatchObject({
      version: 3,
      seatIds: [ownId],
      concessions: [
        { concessionId: CONC_POPCORN, quantity: 2 },
        { concessionId: CONC_COLA, quantity: 1 },
      ],
    });
    expect(patches[0].body).not.toHaveProperty('contact');
    expect(sessionStorage.getItem(`booking-draft:${SHOWTIME_ID}`)).toBeNull();
  });

  it('sends contact only when the change toggle is used', async () => {
    const { seats, ownId } = editSeats();
    const order = orderCheckout({
      items: [
        {
          kind: 'seat',
          label: 'B1',
          unitAmount: 90000,
          lineAmount: 90000,
          seatId: ownId,
          quantity: 1,
          seatTypeCode: 'STANDARD',
          maxOccupancy: 1,
        },
      ],
    });
    vi.stubGlobal('fetch', stubFetch(editMap(order, seats)));
    renderPage(undefined, { seatIds: [ownId], orderId: ORDER_ID, version: 1 });
    await screen.findByText('Popcorn Large');
    fireEvent.click(await screen.findByRole('button', { name: 'Change contact details' }));
    fillContact('New Name', 'new@example.com');
    fireEvent.click(screen.getAllByRole('button', { name: 'Save changes' })[0]);
    await screen.findByText('checkout stub');
    const patch = calls.find((c) => c.method === 'PATCH');
    expect(patch?.body).toMatchObject({ contact: { name: 'New Name', email: 'new@example.com' } });
  });

  it('refetches the order and asks to confirm again on VERSION_CONFLICT', async () => {
    const { seats, ownId } = editSeats();
    const order = orderCheckout({
      items: [
        {
          kind: 'seat',
          label: 'B1',
          unitAmount: 90000,
          lineAmount: 90000,
          seatId: ownId,
          quantity: 1,
          seatTypeCode: 'STANDARD',
          maxOccupancy: 1,
        },
      ],
    });
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...editMap(order, seats),
        [`PATCH ${ORDER_URL}`]: () => err(409, 'ORDER.VERSION_CONFLICT', 'Order changed'),
      }),
    );
    renderPage(undefined, { seatIds: [ownId], orderId: ORDER_ID, version: 1 });
    await screen.findByText('Popcorn Large');
    await screen.findAllByRole('button', { name: 'Save changes' });
    const gets = calls.filter((c) => c.method === 'GET' && c.path === ORDER_URL).length;
    const seatGets = calls.filter((c) => c.method === 'GET' && c.path === SEATS_URL).length;
    fireEvent.click(screen.getAllByRole('button', { name: 'Save changes' })[0]);
    expect(
      await screen.findByText('Your order changed. Review it and confirm again.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'GET' && c.path === ORDER_URL).length,
      ).toBeGreaterThan(gets),
    );
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'GET' && c.path === SEATS_URL).length,
      ).toBeGreaterThan(seatGets),
    );
  });

  it('shows a read-only notice and checkout link for a non-pending order', async () => {
    const { seats, ownId } = editSeats();
    const order = orderCheckout({
      status: 'expired',
      items: [
        {
          kind: 'seat',
          label: 'B1',
          unitAmount: 90000,
          lineAmount: 90000,
          seatId: ownId,
          quantity: 1,
          seatTypeCode: 'STANDARD',
          maxOccupancy: 1,
        },
      ],
    });
    vi.stubGlobal('fetch', stubFetch(editMap(order, seats)));
    renderPage(undefined, { seatIds: [ownId], orderId: ORDER_ID, version: 3 });
    expect(await screen.findByText('This order can no longer be changed.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to checkout' })).toHaveAttribute(
      'href',
      `/checkout/${ORDER_ID}`,
    );
    expect(screen.getAllByRole('button', { name: 'Save changes' })[0]).toBeDisabled();
  });

  it('shows the rate-limit error when guest-session fails and skips POST /orders', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        [`POST ${GUEST_URL}`]: () =>
          new Response(
            JSON.stringify({ success: false, code: 'TOO_MANY_REQUESTS', message: 'Slow down' }),
            {
              status: 429,
              headers: { 'content-type': 'application/json', 'Retry-After': '30' },
            },
          ),
      }),
    );
    await renderLoaded();
    fillContact();
    const submit = screen.getAllByRole('button', { name: 'Create order' })[0];
    fireEvent.click(submit);
    expect(
      await screen.findByText('Too many requests. Try again in 30 seconds.'),
    ).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'POST' && c.path === ORDERS_URL)).toHaveLength(0);
    await waitFor(() => expect(submit).toBeEnabled());

    // next submit retries the guest session, then succeeds
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    fireEvent.click(submit);
    await screen.findByText('checkout stub');
    const guests = calls.filter((c) => c.path === GUEST_URL);
    expect(guests.length).toBeGreaterThanOrEqual(2);
  });

  it('sends exactly one POST for two fast clicks on submit', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    await renderLoaded();
    fillContact();
    const submit = screen.getAllByRole('button', { name: 'Create order' })[0];
    fireEvent.click(submit);
    fireEvent.click(submit);
    await screen.findByText('checkout stub');
    expect(calls.filter((c) => c.method === 'POST' && c.path === ORDERS_URL)).toHaveLength(1);
  });
});

describe('OrderWizardPage edit mode review fixes', () => {
  const ownSeatItem = (ownId: string) => ({
    kind: 'seat' as const,
    label: 'B1',
    unitAmount: 90000,
    lineAmount: 90000,
    seatId: ownId,
    quantity: 1 as const,
    seatTypeCode: 'STANDARD',
    maxOccupancy: 1,
  });

  const editSeats = () => {
    const seats = buildSeats();
    const own = seats.find((s) => s.seatCode === 'B1')!;
    own.availability = 'held';
    return { seats, ownId: own.id };
  };

  const editMap = (order: CheckoutResponseData, seats: ScreeningSeat[]): FetchMap => ({
    [SHOWTIME_URL]: () => ok(showtime),
    [SEATS_URL]: () => ok(inventory(seats)),
    [PRICES_URL]: () => ok(pricesBody),
    [CONCESSIONS_URL]: () => jsonResponse(page()),
    [ORDER_URL]: () => ok(order),
    [`PATCH ${ORDER_URL}`]: () => ok(orderCheckout({ version: 4 })),
  });

  it('shows untouched parts from the refreshed order after VERSION_CONFLICT', async () => {
    const { seats, ownId } = editSeats();
    const added = seats.find((s) => s.seatCode === 'B2')!;
    added.availability = 'held';
    const popcorn = orderCheckout().items[1];
    let conflict = false;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...editMap(orderCheckout(), seats),
        [ORDER_URL]: () =>
          ok(
            conflict
              ? orderCheckout({ version: 4, items: [ownSeatItem(ownId), ownSeatItem(added.id)] })
              : orderCheckout({ items: [ownSeatItem(ownId), popcorn] }),
          ),
        [`PATCH ${ORDER_URL}`]: () => {
          conflict = true;
          return err(409, 'ORDER.VERSION_CONFLICT', 'Order changed');
        },
      }),
    );
    renderPage(undefined, { orderId: ORDER_ID, version: 3 });
    await screen.findByText('STANDARD × 1');
    await waitFor(() =>
      expect(screen.getByLabelText('Popcorn Large quantity')).toHaveTextContent('2'),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Save changes' })[0]);
    expect(await screen.findByText('STANDARD × 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Popcorn Large quantity')).toHaveTextContent('0');
  });

  it('locks the form and refetches the order when PATCH hits ORDER.EXPIRED', async () => {
    const { seats, ownId } = editSeats();
    const order = orderCheckout({ items: [ownSeatItem(ownId)] });
    let gets = 0;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...editMap(order, seats),
        [ORDER_URL]: () => {
          gets += 1;
          return ok(gets === 1 ? order : orderCheckout({ status: 'expired', items: order.items }));
        },
        [`PATCH ${ORDER_URL}`]: () => err(409, 'ORDER.EXPIRED', 'Order expired'),
      }),
    );
    renderPage(undefined, { seatIds: [ownId], orderId: ORDER_ID, version: 3 });
    await screen.findByText('Popcorn Large');
    fireEvent.click(screen.getAllByRole('button', { name: 'Save changes' })[0]);
    expect(await screen.findByText('This order has expired.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Continue that order' })).toHaveAttribute(
      'href',
      `/checkout/${ORDER_ID}`,
    );
    // The refetched order is expired: notice shown, steppers and submit locked.
    expect(await screen.findByText('This order can no longer be changed.')).toBeInTheDocument();
    expect(gets).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('button', { name: 'Save changes' })[0]).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add one Cola' })).toBeDisabled();
  });

  it('shows a field error for an invalid edited email and does not PATCH', async () => {
    const { seats, ownId } = editSeats();
    const order = orderCheckout({ items: [ownSeatItem(ownId)] });
    vi.stubGlobal('fetch', stubFetch(editMap(order, seats)));
    renderPage(undefined, { seatIds: [ownId], orderId: ORDER_ID, version: 1 });
    await screen.findByText('Popcorn Large');
    fireEvent.click(await screen.findByRole('button', { name: 'Change contact details' }));
    fillContact('New Name', 'not-an-email');
    fireEvent.click(screen.getAllByRole('button', { name: 'Save changes' })[0]);
    expect(await screen.findByText('Check the highlighted contact fields.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
  });

  it('keeps the page read-only on an order load error, then Try again enables editing', async () => {
    const { seats, ownId } = editSeats();
    const order = orderCheckout({ items: [ownSeatItem(ownId)] });
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...editMap(order, seats),
        [ORDER_URL]: () => {
          attempt += 1;
          return attempt === 1 ? err(500, 'INTERNAL', 'boom') : ok(order);
        },
      }),
    );
    renderPage(undefined, { seatIds: [ownId], orderId: ORDER_ID, version: 1 });
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    await screen.findByText('Popcorn Large');
    expect(screen.getAllByRole('button', { name: 'Save changes' })[0]).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add one Cola' })).toBeDisabled();
    // The failed load must not have prefilled quantities.
    expect(screen.getByLabelText('Popcorn Large quantity')).toHaveTextContent('0');

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Save changes' })[0]).toBeEnabled(),
    );
    expect(screen.getByRole('button', { name: 'Add one Cola' })).toBeEnabled();
  });
});

it('allows exactly ten million VND and blocks a higher estimated bill', async () => {
  vi.stubGlobal(
    'fetch',
    stubFetch({
      ...defaultMap(),
      [PRICES_URL]: () =>
        ok({ ...pricesBody, prices: [{ ...pricesBody.prices[0], amount: 9_950_000 }] }),
    }),
  );
  await renderLoaded();
  fillContact();
  const add = screen.getByRole('button', { name: 'Add one Popcorn Large' });
  fireEvent.click(add);
  const buttons = screen.getAllByRole('button', { name: 'Create order' });
  for (const button of buttons) expect(button).toBeEnabled();
  fireEvent.click(add);
  expect(screen.getByText(/The order limit is/)).toBeInTheDocument();
  for (const button of buttons) expect(button).toBeDisabled();
});

it.each(['ORDER.SALES_CLOSED', 'ORDER.INVALID_TOTAL'])(
  'drops rejected POST keys after %s',
  async (code) => {
    vi.stubGlobal(
      'fetch',
      stubFetch({ ...defaultMap(), [`POST ${ORDERS_URL}`]: () => err(422, code, 'Rejected') }),
    );
    await renderLoaded();
    fillContact();
    fireEvent.click(screen.getAllByRole('button', { name: 'Create order' })[0]);
    await screen.findByText(
      code === 'ORDER.SALES_CLOSED'
        ? 'Online booking has closed for this showtime.'
        : /Check the current prices/,
    );
    expect(JSON.parse(sessionStorage.getItem(`booking-draft:${SHOWTIME_ID}`)!)).not.toHaveProperty(
      'idempotency',
    );
    expect(screen.queryByRole('button', { name: 'Recover order' })).not.toBeInTheDocument();
    if (code === 'ORDER.SALES_CLOSED')
      expect(screen.getAllByRole('button', { name: 'Create order' })[0]).toBeDisabled();
  },
);

it.each([-10, 10])(
  'uses server time as the wizard crosses the cutoff with %i minutes of clock skew',
  async (skew) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const server = Date.parse('2026-12-22T13:04:30Z');
      vi.setSystemTime(server + skew * 60_000);
      vi.stubGlobal(
        'fetch',
        stubFetch({
          ...defaultMap(),
          [SHOWTIME_URL]: () =>
            jsonResponse({
              success: true,
              message: 'OK',
              timestamp: new Date(server).toISOString(),
              data: { ...showtime, orderCreationDeadline: new Date(server + 30_000).toISOString() },
            }),
        }),
      );
      await renderLoaded();
      fillContact();
      expect(screen.getAllByRole('button', { name: 'Create order' })[0]).toBeEnabled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });
      expect(screen.getAllByRole('button', { name: 'Create order' })[0]).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  },
);

it('shows the page in Vietnamese and translates open errors when the language changes', async () => {
  await setAppLanguage('vi');
  vi.stubGlobal('fetch', stubFetch(defaultMap()));
  renderPage(undefined, { seatIds: ['00000000-0000-4000-8000-000000000001'] });
  expect(await screen.findByText('Chọn bắp nước')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Thêm một Cola' }));
  expect(await screen.findByText('Ghế thường × 1')).toBeInTheDocument();

  fireEvent.click(screen.getAllByRole('button', { name: 'Tạo đơn hàng' })[0]);
  expect(await screen.findByText('Vui lòng nhập họ và tên')).toBeInTheDocument();
  expect(screen.getByText('Vui lòng nhập địa chỉ email hợp lệ')).toBeInTheDocument();

  await act(async () => {
    await setAppLanguage('en');
  });
  expect(screen.getByText('Check the highlighted contact fields.')).toBeInTheDocument();
  expect(screen.getByText('Enter your full name')).toBeInTheDocument();
});
