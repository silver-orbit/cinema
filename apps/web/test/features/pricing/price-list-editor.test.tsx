import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { getGetPriceListQueryKey } from '@/api/generated/endpoints/pricing/pricing';
import {
  getPreviewShowtimePricesQueryKey,
  getGetPublicShowtimePricesQueryKey,
  getListShowtimesQueryKey,
} from '@/api/generated/endpoints/showtimes/showtimes';
import { invalidatePreviews } from '@/features/pricing/pricing.queries';
import { PriceListEditorPage } from '@/features/pricing/price-list-editor-page';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  calls,
  CINEMA_ID,
  cinemaAdmin,
  detail,
  err,
  LIST_ID,
  makeDetail,
  makeSchedule,
  page,
  seatTypes,
  SHOWTIME_ID,
  stubFetch,
  type FetchMap,
} from './pricing.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const useSessionMock = vi.mocked(useSession);

const baseMap = (overrides: FetchMap = {}): FetchMap => ({
  '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
  '/api/v1/admin/seat-types': () => page(seatTypes),
  '/api/v1/admin/showtimes': () => page([]),
  [`/api/v1/admin/price-lists/${LIST_ID}`]: () => detail(makeDetail()),
  ...overrides,
});

const posts = () =>
  calls.filter(
    (c) =>
      c.method === 'POST' &&
      new URL(c.url, 'http://localhost').pathname === '/api/v1/admin/price-lists',
  );
const patches = () =>
  calls.filter(
    (c) =>
      c.method === 'PATCH' &&
      new URL(c.url, 'http://localhost').pathname === `/api/v1/admin/price-lists/${LIST_ID}`,
  );

function renderEditor(url: string, user: SessionUser = adminUser) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(
    [
      { path: '/admin/pricing/new', element: <PriceListEditorPage /> },
      { path: '/admin/pricing/:id', element: <PriceListEditorPage /> },
      { path: '/admin/pricing', element: <div>Pricing list</div> },
    ],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

async function fillRequired() {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Holiday list' } });
  fireEvent.change(screen.getByLabelText('Valid from'), { target: { value: '2026-12-20' } });
  fireEvent.change(screen.getByLabelText('Valid to (optional)'), {
    target: { value: '2026-12-31' },
  });
}

async function selectOption(trigger: HTMLElement, name: RegExp | string) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PriceListEditorPage create', () => {
  it('creates a chain list with only non-empty rows', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          'POST /api/v1/admin/price-lists': () => detail(makeDetail()),
        }),
      ),
    );
    const { router } = renderEditor('/admin/pricing/new');
    await screen.findByLabelText('Standard (STD)');
    await fillRequired();
    fireEvent.change(screen.getByLabelText('Standard (STD)'), { target: { value: '80000' } });
    fireEvent.change(screen.getByLabelText('Sunday'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create price list' }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].body).toEqual({
      name: 'Holiday list',
      cinemaId: null,
      validFrom: '2026-12-20',
      validTo: '2026-12-31',
      active: true,
      seatPrices: [{ seatTypeCode: 'STD', amount: 80000 }],
      dimensionSurcharges: [],
      experienceSurcharges: [],
      weekdaySurcharges: [{ weekday: 7, amount: 0 }],
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/admin/pricing/${LIST_ID}`));
  });

  it('requires a cinema when switching chain → cinema, and clears it switching back', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(baseMap({ 'POST /api/v1/admin/price-lists': () => detail(makeDetail()) })),
    );
    renderEditor('/admin/pricing/new');
    await screen.findByLabelText('Standard (STD)');
    await fillRequired();

    fireEvent.click(screen.getByRole('radio', { name: 'One cinema' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create price list' }));
    expect(await screen.findByText('Select a cinema')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);

    await selectOption(screen.getByLabelText('Cinema'), 'Rap Demo');
    fireEvent.click(screen.getByRole('button', { name: 'Create price list' }));
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].body).toMatchObject({ cinemaId: CINEMA_ID });
  });

  it('shows a cinema list requires picking a cinema field only in cinema scope', async () => {
    vi.stubGlobal('fetch', stubFetch(baseMap()));
    renderEditor('/admin/pricing/new');
    await screen.findByLabelText('Standard (STD)');
    expect(screen.queryByLabelText('Cinema')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'One cinema' }));
    expect(screen.getByLabelText('Cinema')).toBeInTheDocument();
  });
});

describe('PriceListEditorPage edit', () => {
  const renderDetail = () => renderEditor(`/admin/pricing/${LIST_ID}`);

  it('patches only the changed field', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({ [`PATCH /api/v1/admin/price-lists/${LIST_ID}`]: () => detail(makeDetail()) }),
      ),
    );
    renderDetail();
    const name = await screen.findByLabelText('Name');
    expect(name).toHaveValue('Default ticket prices');
    fireEvent.change(name, { target: { value: 'Renamed' } });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body).toEqual({ name: 'Renamed' });
  });

  it('sends [] for a fully cleared group and nothing for untouched groups', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({ [`PATCH /api/v1/admin/price-lists/${LIST_ID}`]: () => detail(makeDetail()) }),
      ),
    );
    renderDetail();
    const sunday = await screen.findByLabelText('Sunday');
    expect(sunday).toHaveValue('10000');
    fireEvent.change(sunday, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body).toEqual({ weekdaySurcharges: [] });
  });

  it('disables Save with no changes and resets on Discard', async () => {
    vi.stubGlobal('fetch', stubFetch(baseMap()));
    renderDetail();
    const name = await screen.findByLabelText('Name');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    fireEvent.change(name, { target: { value: 'Other' } });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(name).toHaveValue('Default ticket prices');
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument();
  });

  it('maps a 400 seatPrices.0 error onto the sent seat row', async () => {
    // The saved list has STD row 0, VIP row 1; clearing VIP leaves STD at index 0.
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          [`PATCH /api/v1/admin/price-lists/${LIST_ID}`]: () =>
            err(400, 'VALIDATION', 'bad', [{ field: 'seatPrices.0', message: 'Too small' }]),
        }),
      ),
    );
    renderDetail();
    const vip = await screen.findByLabelText('VIP (VIP)');
    fireEvent.change(vip, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Too small')).toBeInTheDocument();
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
  });

  it('shows OVERLAP on validFrom and keeps the inputs', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          [`PATCH /api/v1/admin/price-lists/${LIST_ID}`]: () =>
            err(409, 'PRICE_LIST.OVERLAP', 'overlap'),
        }),
      ),
    );
    renderDetail();
    const from = await screen.findByLabelText('Valid from');
    fireEvent.change(from, { target: { value: '2026-02-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findAllByText(
        'Another active price list for this scope covers some of these dates.',
      ),
    ).not.toHaveLength(0);
    expect(from).toHaveValue('2026-02-01');
  });

  it('shows IN_USE as a top alert and keeps the inputs', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          [`PATCH /api/v1/admin/price-lists/${LIST_ID}`]: () =>
            err(409, 'PRICE_LIST.IN_USE', 'in use'),
        }),
      ),
    );
    renderDetail();
    const name = await screen.findByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(
      await screen.findByText(/on-sale published screening would lose a base price/),
    ).toBeInTheDocument();
    expect(name).toHaveValue('Renamed');
  });

  it('moves the baseline to refetched data while the form is clean', async () => {
    let remote = makeDetail({
      seatPrices: [
        { seatTypeCode: 'STD', amount: 80000 },
        { seatTypeCode: 'VIP', amount: 100000 },
      ],
    });
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          [`/api/v1/admin/price-lists/${LIST_ID}`]: () => detail(remote),
          [`PATCH /api/v1/admin/price-lists/${LIST_ID}`]: () => detail(remote),
        }),
      ),
    );
    const { queryClient } = renderDetail();
    const vip = await screen.findByLabelText('VIP (VIP)');
    expect(vip).toHaveValue('100000');

    remote = makeDetail({
      updatedAt: '2026-12-20T00:00:00Z',
      seatPrices: [
        { seatTypeCode: 'STD', amount: 80000 },
        { seatTypeCode: 'VIP', amount: 120000 },
      ],
    });
    await queryClient.invalidateQueries();
    await waitFor(() => expect(vip).toHaveValue('120000'));

    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body).toEqual({ name: 'Renamed' });
  });

  it('keeps the stale baseline for diffing while the form is dirty', async () => {
    let remote = makeDetail({
      seatPrices: [
        { seatTypeCode: 'STD', amount: 80000 },
        { seatTypeCode: 'VIP', amount: 100000 },
      ],
    });
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          [`/api/v1/admin/price-lists/${LIST_ID}`]: () => detail(remote),
          [`PATCH /api/v1/admin/price-lists/${LIST_ID}`]: () => detail(remote),
        }),
      ),
    );
    const { queryClient } = renderDetail();
    const name = await screen.findByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Renamed' } });

    remote = makeDetail({
      updatedAt: '2026-12-20T00:00:00Z',
      seatPrices: [
        { seatTypeCode: 'STD', amount: 80000 },
        { seatTypeCode: 'VIP', amount: 120000 },
      ],
    });
    await queryClient.invalidateQueries();
    await waitFor(() => expect(screen.getByLabelText('VIP (VIP)')).toHaveValue('100000'));

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0].body).toEqual({ name: 'Renamed' });
  });

  it('shows "Price list not found" for an unknown id', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          [`/api/v1/admin/price-lists/${LIST_ID}`]: () => err(404, 'PRICE_LIST.NOT_FOUND', 'nf'),
        }),
      ),
    );
    renderDetail();
    expect(await screen.findByText('Price list not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return to pricing' })).toBeInTheDocument();
  });
});

describe('PriceListEditorPage preview', () => {
  const previewMap = (prices: () => Response): FetchMap =>
    baseMap({
      '/api/v1/admin/showtimes': () => page([makeSchedule()]),
      [`/api/v1/admin/showtimes/${SHOWTIME_ID}/prices`]: prices,
    });

  async function selectScreening() {
    await screen.findByLabelText('Name');
    // chain list → preview requires picking a cinema first
    await selectOption(screen.getByLabelText('Cinema'), 'Rap Demo');
    // screenings fetch pends briefly — label exists before the trigger does
    await selectOption(await screen.findByLabelText('Screening'), /Stellar Odyssey/);
  }

  it('lists the saved preview and NO_MATCH seat codes, never 0 ₫', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        previewMap(() =>
          err(422, 'PRICING.NO_MATCH', 'missing', [
            { field: 'seatTypeCode', message: 'VIP', code: 'PRICING.NO_MATCH' },
          ]),
        ),
      ),
    );
    renderEditor(`/admin/pricing/${LIST_ID}`);
    await selectScreening();
    expect(await screen.findByText(/No base price for VIP/)).toBeInTheDocument();
    expect(screen.queryByText('0 ₫')).not.toBeInTheDocument();
  });

  it('shows the price breakdown table', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        previewMap(() =>
          detail({
            showtimeId: SHOWTIME_ID,
            currency: 'VND',
            prices: [
              {
                seatTypeCode: 'STD',
                amount: 110000,
                maxOccupancy: 1,
                breakdown: {
                  base: 80000,
                  dimensionAmount: 0,
                  experienceAmount: 20000,
                  weekdayAmount: 10000,
                },
              },
            ],
          }),
        ),
      ),
    );
    renderEditor(`/admin/pricing/${LIST_ID}`);
    await selectScreening();
    expect(await screen.findByText('110.000 ₫')).toBeInTheDocument();
    expect(screen.getByText('80.000 ₫')).toBeInTheDocument();
  });

  it('refetches the preview after a save', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...previewMap(() => detail({ showtimeId: SHOWTIME_ID, currency: 'VND', prices: [] })),
        [`PATCH /api/v1/admin/price-lists/${LIST_ID}`]: () =>
          detail(makeDetail({ name: 'Renamed' })),
      }),
    );
    renderEditor(`/admin/pricing/${LIST_ID}`);
    await selectScreening();
    const priceCalls = () =>
      calls.filter(
        (c) => c.method === 'GET' && c.url === `/api/v1/admin/showtimes/${SHOWTIME_ID}/prices`,
      );
    await waitFor(() => expect(priceCalls()).toHaveLength(1));

    const name = screen.getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(priceCalls()).toHaveLength(2));
  });

  it('clamps the preview date when saved validity moves', async () => {
    let remote = makeDetail({ validFrom: '2026-12-01', validTo: '2026-12-31' });
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...previewMap(() => detail({ showtimeId: SHOWTIME_ID, currency: 'VND', prices: [] })),
        [`/api/v1/admin/price-lists/${LIST_ID}`]: () => detail(remote),
      }),
    );
    const { queryClient } = renderEditor(`/admin/pricing/${LIST_ID}`);
    const dateInput = await screen.findByLabelText('Business date');
    fireEvent.change(dateInput, { target: { value: '2026-12-20' } });
    await selectScreening();
    const priceCalls = () =>
      calls.filter(
        (c) => c.method === 'GET' && c.url === `/api/v1/admin/showtimes/${SHOWTIME_ID}/prices`,
      );
    await waitFor(() => expect(priceCalls()).toHaveLength(1));

    remote = makeDetail({ validFrom: '2026-12-25', validTo: '2026-12-31' });
    await queryClient.invalidateQueries({ queryKey: getGetPriceListQueryKey(LIST_ID) });

    await waitFor(() => expect(dateInput).toHaveValue('2026-12-25'));
    expect(await screen.findByLabelText('Screening')).toHaveTextContent('Select a screening');
    expect(priceCalls()).toHaveLength(1);
    await waitFor(() =>
      expect(
        calls.some((c) => {
          const u = new URL(c.url, 'http://localhost');
          return (
            u.pathname === '/api/v1/admin/showtimes' &&
            u.searchParams.get('from') === '2026-12-25' &&
            u.searchParams.get('to') === '2026-12-25'
          );
        }),
      ).toBe(true),
    );
  });

  it('offers cinemas and screenings beyond the first page', async () => {
    const manyCinemas = Array.from({ length: 100 }, (_, i) => ({
      ...cinemaAdmin,
      id: `cinema-${i}`,
      name: `Cinema ${i}`,
    }));
    const manyShowtimes = Array.from({ length: 100 }, (_, i) =>
      makeSchedule({ id: `st-${i}`, movie: { ...makeSchedule().movie, title: `Show ${i}` } }),
    );
    const pageParam = (url?: string) =>
      Number(new URL(url ?? '', 'http://localhost').searchParams.get('page') ?? '1');
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          '/api/v1/admin/cinemas': (_i, url) =>
            pageParam(url) === 1
              ? page(manyCinemas)
              : page([{ ...cinemaAdmin, id: CINEMA_ID, name: 'Cinema 101' }]),
          '/api/v1/admin/showtimes': (_i, url) =>
            pageParam(url) === 1
              ? page(manyShowtimes)
              : page([makeSchedule({ movie: { ...makeSchedule().movie, title: 'Show 101' } })]),
        }),
      ),
    );
    renderEditor(`/admin/pricing/${LIST_ID}`);
    await screen.findByLabelText('Name');
    await selectOption(screen.getByLabelText('Cinema'), 'Cinema 101');
    await selectOption(await screen.findByLabelText('Screening'), /Show 101/);
    expect(screen.getByLabelText('Screening')).toHaveTextContent(/Show 101/);
  });

  it('notes the preview reflects saved data while the form is dirty', async () => {
    vi.stubGlobal('fetch', stubFetch(previewMap(() => detail({ prices: [] }))));
    renderEditor(`/admin/pricing/${LIST_ID}`);
    const name = await screen.findByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Other' } });
    expect(screen.getByText('Preview shows saved prices. Save to update it.')).toBeInTheDocument();
  });
});

it('invalidates price previews for all screenings but keeps catalog prices and schedules', async () => {
  const client = createTestQueryClient();
  const previews = [SHOWTIME_ID, 'another-screening'].map((id) =>
    getPreviewShowtimePricesQueryKey(id),
  );
  const other = [getGetPublicShowtimePricesQueryKey(SHOWTIME_ID), getListShowtimesQueryKey()];
  for (const key of [...previews, ...other]) client.setQueryData(key, {});

  await invalidatePreviews(client);

  for (const key of previews) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of other) expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});
