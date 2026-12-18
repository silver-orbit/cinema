import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowtimePublic } from '@/api/generated/model';
import { ScreeningSelector } from '@/features/showtimes/screening-selector/screening-selector';
import {
  CINEMA_A,
  CINEMA_B,
  cinemaContextShowtimes,
  makeShowtime,
  movieContextShowtimes,
  notOnSaleShowtime,
} from '../../fixtures/showtimes';
import { renderWithProviders } from '../../render';

// Fixed "today": 2026-06-15 10:00 Vietnam (= 03:00Z), business date 2026-06-15.
const NOW = new Date('2026-06-15T03:00:00Z');
const TODAY = '2026-06-15';

function showtimePage(data: ShowtimePublic[], meta?: { page?: number; totalPages?: number }) {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: {
        page: meta?.page ?? 1,
        limit: 100,
        total: data.length,
        totalPages: meta?.totalPages ?? 1,
      },
      message: 'OK',
      timestamp: '2026-06-15T00:00:00Z',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

const cinemasPage = () =>
  new Response(
    JSON.stringify({
      success: true,
      data: [CINEMA_A, CINEMA_B],
      meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
      message: 'OK',
      timestamp: '2026-06-15T00:00:00Z',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

type Handler = (url: URL) => Response | Promise<Response>;

function stubFetch(handler: Handler) {
  const calls: URL[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        'http://localhost',
      );
      calls.push(url);
      if (url.pathname === '/api/v1/catalog/cinemas') {
        return Promise.resolve(cinemasPage());
      }
      return Promise.resolve(handler(url));
    }),
  );
  return calls;
}

const showtimeCalls = (calls: URL[]) =>
  calls.filter((u) => u.pathname === '/api/v1/catalog/showtimes');

const renderSelector = (ui: ReactElement, path = '/movies/stellar-odyssey') =>
  renderWithProviders(
    <Routes>
      <Route path="*" element={ui} />
    </Routes>,
    { path },
  );

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ScreeningSelector — movie context', () => {
  it('requests showtimes for the movie on the first day tab, then switches day and filters', async () => {
    const calls = stubFetch((url) => {
      if (url.searchParams.get('showDate') === TODAY) return showtimePage(movieContextShowtimes);
      return showtimePage([]);
    });
    const { router } = renderSelector(<ScreeningSelector movieId="m-1" />);

    expect(await screen.findByText('CTS Central')).toBeInTheDocument();
    const first = showtimeCalls(calls)[0];
    expect(first.searchParams.get('movieId')).toBe('m-1');
    expect(first.searchParams.get('showDate')).toBe(TODAY);
    expect(first.searchParams.get('limit')).toBe('100');
    expect(first.searchParams.get('page')).toBe('1');

    // grouped by cinema, version labels present
    expect(screen.getByRole('heading', { name: 'CTS Riverside' })).toBeInTheDocument();
    expect(screen.getAllByText(/3D · IMAX/).length).toBeGreaterThan(0);

    // day tab switch → URL + request
    fireEvent.click(screen.getByRole('button', { name: 'Tue 16/06' }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('showDate')).toBe('2026-06-16');
    });
    expect(router.state.location.search).toContain('date=2026-06-16');

    // cinema filter → request with cinemaId
    fireEvent.click(screen.getByRole('combobox', { name: 'Cinema' }));
    fireEvent.click(await screen.findByRole('option', { name: 'CTS Riverside' }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('cinemaId')).toBe(CINEMA_B.id);
    });

    // dimension filter
    fireEvent.click(screen.getByRole('combobox', { name: 'Dimension' }));
    fireEvent.click(await screen.findByRole('option', { name: '3D' }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('dimension')).toBe('3D');
    });
  });

  it('links on-sale times to the seat page and marks not-on-sale as non-interactive', async () => {
    vi.setSystemTime(new Date('2026-06-15T03:00:00Z'));
    stubFetch(() =>
      showtimePage([
        movieContextShowtimes[0],
        notOnSaleShowtime,
        makeShowtime({
          id: 'st-closed',
          isOnSale: false,
          salesOpenAt: '2026-06-01T00:00:00+07:00',
        }),
      ]),
    );
    renderSelector(<ScreeningSelector movieId="m-1" />);

    const book = await screen.findByRole('link', {
      name: /Book 19:45, Room 2, 2D · STANDARD.*CTS Central/,
    });
    expect(book).toHaveAttribute('href', '/showtimes/st-1/seats');
    expect(await screen.findByText(/Opens 16\/06\/2026 08:00/)).toBeInTheDocument();
    expect(screen.getByText('Sales closed')).toBeInTheDocument();
    // not-on-sale must not be a link
    expect(screen.queryByRole('link', { name: /Book.*Opens/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Book / })).toHaveLength(1);
  });

  it('shows empty state and clears filters', async () => {
    const calls = stubFetch(() => showtimePage([]));
    renderSelector(<ScreeningSelector movieId="m-1" />, `/movies/x?dimension=3D`);
    expect(await screen.findByText('No showtimes on this date.')).toBeInTheDocument();
    expect(showtimeCalls(calls)[0].searchParams.get('dimension')).toBe('3D');

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('dimension')).toBeNull();
    });
  });

  it('shows the error and retries', async () => {
    let fail = true;
    stubFetch(() =>
      fail
        ? new Response(JSON.stringify({ success: false, code: 'X', message: 'Downstream error' }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
          })
        : showtimePage(movieContextShowtimes),
    );
    renderSelector(<ScreeningSelector movieId="m-1" />);

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('CTS Central')).toBeInTheDocument();
  });

  it('loads the next page on demand', async () => {
    const calls = stubFetch((url) =>
      url.searchParams.get('page') === '2'
        ? showtimePage([movieContextShowtimes[2]], { page: 2, totalPages: 2 })
        : showtimePage([movieContextShowtimes[0]], { totalPages: 2 }),
    );
    renderSelector(<ScreeningSelector movieId="m-1" />);

    const more = await screen.findByRole('button', { name: 'Load more showtimes' });
    fireEvent.click(more);
    await waitFor(() =>
      expect(showtimeCalls(calls).some((u) => u.searchParams.get('page') === '2')).toBe(true),
    );
    expect(await screen.findByText('CTS Riverside')).toBeInTheDocument();
  });
});

describe('ScreeningSelector — cinema context', () => {
  it('requests by cinemaId, hides the cinema filter and groups by movie', async () => {
    const calls = stubFetch(() => showtimePage(cinemaContextShowtimes));
    renderSelector(<ScreeningSelector cinemaId={CINEMA_A.id} />, '/cinemas/cts-central');

    expect(await screen.findByRole('link', { name: 'Stellar Odyssey' })).toHaveAttribute(
      'href',
      '/movies/stellar-odyssey',
    );
    expect(screen.getByRole('link', { name: 'Winter Echoes' })).toHaveAttribute(
      'href',
      '/movies/winter-echoes',
    );
    expect(screen.queryByRole('combobox', { name: 'Cinema' })).not.toBeInTheDocument();
    const first = showtimeCalls(calls)[0];
    expect(first.searchParams.get('cinemaId')).toBe(CINEMA_A.id);
    expect(first.searchParams.get('movieId')).toBeNull();
  });
});
