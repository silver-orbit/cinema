import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowtimeSchedule } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { ShowtimeDetailPage } from '@/features/showtimes-admin/showtime-detail-page';
import { i18n } from '@/i18n';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  calls,
  err,
  jsonResponse,
  makeSchedule,
  SHOWTIME_ID,
  staffUser,
  stubFetch,
  type FetchMap,
} from './showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const useSessionMock = vi.mocked(useSession);

const ST_URL = `/api/v1/admin/showtimes/${SHOWTIME_ID}`;

const prices = {
  showtimeId: SHOWTIME_ID,
  currency: 'VND',
  prices: [
    { seatTypeCode: 'STANDARD', amount: 90000, maxOccupancy: 1, breakdown: {} },
    { seatTypeCode: 'VIP', amount: 120000, maxOccupancy: 1, breakdown: {} },
  ],
};

const draftMap = (st: ShowtimeSchedule = makeSchedule(), overrides: FetchMap = {}): FetchMap => ({
  '/api/v1/admin/cinemas': () => jsonResponse({ success: true, data: [], meta: {} }),
  [`/api/v1/admin/cinemas/${st.cinemaId}/rooms`]: () =>
    jsonResponse({ success: true, data: [], meta: {} }),
  '/api/v1/admin/movies': () => jsonResponse({ success: true, data: [], meta: {} }),
  [`${ST_URL}/prices`]: () => jsonResponse({ success: true, data: prices }),
  [ST_URL]: () => jsonResponse({ success: true, data: st }),
  ...overrides,
});

function renderDetail(url = `/admin/showtimes/${SHOWTIME_ID}`, user: SessionUser = adminUser) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(
    [
      { path: '/admin/showtimes/:id', element: <ShowtimeDetailPage /> },
      { path: '/admin/showtimes', element: <div>list page</div> },
    ],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router };
}

const dialog = () => screen.getByRole('dialog');

beforeEach(() => {
  // Fixtures screen on 2026-12-20; only Date is faked so async waits still run.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-19T10:00:00+07:00'));
  vi.clearAllMocks();
  calls.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('ShowtimeDetailPage', () => {
  it('renders a draft screening on a direct URL with the price preview', async () => {
    vi.stubGlobal('fetch', stubFetch(draftMap()));
    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Stellar Odyssey' })).toBeInTheDocument();
    expect(screen.getByText('Rap Demo')).toBeInTheDocument();
    expect(screen.getByText('Room 1 · Layout v3')).toBeInTheDocument();
    expect(screen.getByText('2D, IMAX, English audio, Vietnamese subtitles')).toBeInTheDocument();
    expect(screen.getByText('Default (05:00 three days before)')).toBeInTheDocument();
    expect(await screen.findByText(/120\.000/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to showtimes' })).toHaveAttribute(
      'href',
      '/admin/showtimes',
    );
    // Draft actions
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change sales opening' })).toBeInTheDocument();
  });

  it('shows Screening not found on a 404 and skips other requests', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        [ST_URL]: () => err(404, 'SHOWTIME.NOT_FOUND', 'not found'),
      }),
    );
    renderDetail();
    expect(await screen.findByText('Screening not found')).toBeInTheDocument();
    expect(calls.every((c) => new URL(c.url, 'http://localhost').pathname === ST_URL)).toBe(true);
  });

  it('hides actions for staff (read-only)', async () => {
    vi.stubGlobal('fetch', stubFetch(draftMap()));
    renderDetail(undefined, staffUser);
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('keeps edit and delete but hides publish for an elapsed draft', async () => {
    vi.stubGlobal('fetch', stubFetch(draftMap(makeSchedule({ startAt: '2020-01-01T10:00:00Z' }))));
    renderDetail();
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete/ })).toBeInTheDocument();
  });

  it('publishes with the server default sales opening', async () => {
    const published = makeSchedule({
      status: 'published',
      phase: 'scheduled',
      publishedAt: '2026-12-17T00:00:00Z',
      salesOpenAt: '2026-12-17T05:00:00+07:00',
    });
    vi.stubGlobal(
      'fetch',
      stubFetch(
        draftMap(makeSchedule(), {
          [`POST ${ST_URL}/publish`]: () => jsonResponse({ success: true, data: published }),
        }),
      ),
    );
    renderDetail();
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByText(/the server applies its default/i)).toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Publish' }));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'POST' && c.url === `${ST_URL}/publish`),
      ).toHaveLength(1),
    );
  });

  it('changes the sales opening and reports SALES_LOCKED', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        draftMap(makeSchedule(), {
          [`PATCH ${ST_URL}/sales-window`]: () => err(409, 'SHOWTIME.SALES_LOCKED', 'locked'),
        }),
      ),
    );
    renderDetail();
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    fireEvent.click(screen.getByRole('button', { name: 'Change sales opening' }));

    fireEvent.click(await screen.findByLabelText('Open at a specific time'));
    fireEvent.change(screen.getByLabelText('Opens at'), {
      target: { value: '2026-12-18T09:00' },
    });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText('Sales already opened. The opening time can no longer be changed.'),
    ).toBeInTheDocument();
    const patches = calls.filter((c) => c.method === 'PATCH' && c.url === `${ST_URL}/sales-window`);
    expect(patches[0].body).toEqual({ salesOpenAt: '2026-12-18T09:00:00+07:00' });
  });

  it('sends Use default as null', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        draftMap(makeSchedule(), {
          [`PATCH ${ST_URL}/sales-window`]: () =>
            jsonResponse({ success: true, data: makeSchedule() }),
        }),
      ),
    );
    renderDetail();
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    fireEvent.click(screen.getByRole('button', { name: 'Change sales opening' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(
        calls.filter((c) => c.method === 'PATCH' && c.url === `${ST_URL}/sales-window`),
      ).toHaveLength(1),
    );
    expect(
      calls.filter((c) => c.method === 'PATCH' && c.url === `${ST_URL}/sales-window`)[0].body,
    ).toEqual({ salesOpenAt: null });
  });

  it('cancels a published screening with a reason, one request on double click', async () => {
    const published = makeSchedule({ status: 'published', phase: 'scheduled' });
    vi.stubGlobal(
      'fetch',
      stubFetch(
        draftMap(published, {
          [`POST ${ST_URL}/cancel`]: () =>
            jsonResponse({
              success: true,
              data: { ...published, status: 'cancelled', cancelReason: 'Low demand' },
            }),
        }),
      ),
    );
    renderDetail();
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel screening' }));

    fireEvent.keyDown(await screen.findByLabelText('Reason'), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Low demand' }));
    const confirm = within(dialog()).getByRole('button', { name: 'Cancel screening' });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(calls.filter((c) => c.method === 'POST' && c.url === `${ST_URL}/cancel`)).toHaveLength(
        1,
      ),
    );
    expect(
      calls.filter((c) => c.method === 'POST' && c.url === `${ST_URL}/cancel`)[0].body,
    ).toEqual({ reason: 'Low demand', note: null });
  });

  it('keeps the dialog and shows HAS_BOOKINGS', async () => {
    const published = makeSchedule({ status: 'published', phase: 'scheduled' });
    vi.stubGlobal(
      'fetch',
      stubFetch(
        draftMap(published, {
          [`POST ${ST_URL}/cancel`]: () => err(409, 'SHOWTIME.HAS_BOOKINGS', 'bookings exist'),
        }),
      ),
    );
    renderDetail();
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel screening' }));
    const confirmBtn = within(dialog()).getByRole('button', { name: 'Cancel screening' });
    await waitFor(() => expect(confirmBtn).toBeEnabled());
    fireEvent.click(confirmBtn);
    expect(
      await screen.findByText('This screening has sold or held seats and cannot be cancelled.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Reason')).toBeInTheDocument();
  });

  it('deletes a draft and navigates back to the list', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        draftMap(makeSchedule(), {
          [`DELETE ${ST_URL}`]: () => new Response(null, { status: 204 }),
        }),
      ),
    );
    const { router } = renderDetail();
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/showtimes'));
    expect(calls.filter((c) => c.method === 'DELETE' && c.url === ST_URL)).toHaveLength(1);
  });

  it('shows the page and its confirm dialog in Vietnamese', async () => {
    await i18n.changeLanguage('vi');
    vi.stubGlobal('fetch', stubFetch(draftMap()));
    renderDetail();

    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    expect(screen.getByRole('link', { name: 'Về danh sách suất chiếu' })).toBeInTheDocument();
    expect(screen.getByText('Room 1 · Sơ đồ v3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xuất bản' }));
    expect(within(dialog()).getByText('Xuất bản suất chiếu này?')).toBeInTheDocument();
  });
});
