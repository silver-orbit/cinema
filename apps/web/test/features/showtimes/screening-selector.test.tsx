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

function showtimePage(
  data: ShowtimePublic[],
  meta?: { page?: number; totalPages?: number },
  serverNow = new Date(),
) {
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
      timestamp: serverNow.toISOString(),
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
      timestamp: new Date().toISOString(),
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

type Handler = (url: URL) => Response | Promise<Response>;

function stubFetch(handler: Handler, cinemasHandler: Handler = () => cinemasPage()) {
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
        return Promise.resolve(cinemasHandler(url));
      }
      return Promise.resolve(handler(url));
    }),
  );
  return calls;
}

const cinemaCalls = (calls: URL[]) => calls.filter((u) => u.pathname === '/api/v1/catalog/cinemas');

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

    expect(await screen.findByRole('heading', { name: 'CTS Central' })).toBeInTheDocument();
    const first = showtimeCalls(calls)[0];
    expect(first.searchParams.get('movieId')).toBe('m-1');
    expect(first.searchParams.get('showDate')).toBe(TODAY);
    expect(first.searchParams.get('limit')).toBe('100');
    expect(first.searchParams.get('page')).toBe('1');

    // grouped by cinema, version labels present
    expect(screen.getByRole('heading', { name: 'CTS Riverside' })).toBeInTheDocument();
    expect(screen.getAllByText(/3D, IMAX/).length).toBeGreaterThan(0);

    // day tab switch → URL + request
    fireEvent.click(screen.getByRole('button', { name: 'Tue 16/06' }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('showDate')).toBe('2026-06-16');
    });
    expect(router.state.location.search).toContain('date=2026-06-16');

    // cinema card filter → request with cinemaId
    fireEvent.click(screen.getByRole('button', { name: /CTS Riverside/ }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('cinemaId')).toBe(CINEMA_B.id);
    });

    // format dropdowns are hidden in movie detail context
    expect(screen.queryByRole('combobox', { name: 'Dimension' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Experience' })).not.toBeInTheDocument();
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
      name: /Book 19:45, Room 2, 2D, STANDARD.*CTS Central/,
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
    renderSelector(<ScreeningSelector movieId="m-1" />, `/movies/x?cinema=${CINEMA_B.id}`);
    expect(await screen.findByText('No showtimes on this date.')).toBeInTheDocument();
    expect(showtimeCalls(calls)[0].searchParams.get('cinemaId')).toBe(CINEMA_B.id);

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('cinemaId')).toBeNull();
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
    expect(await screen.findByRole('heading', { name: 'CTS Central' })).toBeInTheDocument();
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
    expect(await screen.findByRole('heading', { name: 'CTS Riverside' })).toBeInTheDocument();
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
    expect(cinemaCalls(calls)).toHaveLength(0);
  });
});

describe('ScreeningSelector — sale window refresh', () => {
  const A = makeShowtime({
    id: 'st-open',
    isOnSale: false,
    salesOpenAt: '2026-06-15T03:01:00Z', // NOW + 60s
    salesCloseAt: '2026-06-15T10:00:00Z',
  });
  const B = makeShowtime({
    id: 'st-close',
    isOnSale: true,
    salesOpenAt: '2026-06-01T00:00:00Z',
    salesCloseAt: '2026-06-15T03:12:00Z',
    orderCreationDeadline: '2026-06-15T03:02:00Z', // NOW + 120s
    startAt: '2026-06-15T20:30:00+07:00',
  });

  it('refreshes across open and close boundaries without reload', async () => {
    let first = true;
    const calls = stubFetch(() => {
      if (first) {
        first = false;
        return showtimePage([A, B]);
      }
      // A confirmed on sale; B still reported on sale to prove the client-side guard
      return showtimePage([makeShowtime({ ...A, isOnSale: true }), B]);
    });
    renderSelector(<ScreeningSelector movieId="m-1" />);

    expect(await screen.findByText(/Opens 15\/06\/2026 10:01/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Book.*19:45/ })).not.toBeInTheDocument();
    const before = showtimeCalls(calls).length;

    await vi.advanceTimersByTimeAsync(61_000);
    await waitFor(() => expect(showtimeCalls(calls).length).toBeGreaterThan(before));
    expect(await screen.findByRole('link', { name: /Book 19:45.*CTS Central/ })).toHaveAttribute(
      'href',
      '/showtimes/st-open/seats',
    );

    await vi.advanceTimersByTimeAsync(60_000);
    // B's closeAt passed: no longer a link even though BE still says isOnSale
    await waitFor(() => expect(screen.getAllByRole('link', { name: /^Book / })).toHaveLength(1));
    expect(screen.getByText('Sales closed')).toBeInTheDocument();
  });

  it('shows "Opening…" with a retry banner when the refetch fails, then recovers', async () => {
    let first = true;
    let fail = true;
    stubFetch(() => {
      if (first) {
        first = false;
        return showtimePage([A]);
      }
      if (fail) {
        return new Response(JSON.stringify({ success: false, code: 'X', message: 'err' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        });
      }
      return showtimePage([makeShowtime({ ...A, isOnSale: true })]);
    });
    renderSelector(<ScreeningSelector movieId="m-1" />);

    await screen.findByText(/Opens 15\/06\/2026 10:01/);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(await screen.findByText('Opening…')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Book / })).not.toBeInTheDocument();
    expect(
      screen.getByText("Couldn't refresh showtimes. Some times may be out of date."),
    ).toBeInTheDocument();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(
        screen.queryByText("Couldn't refresh showtimes. Some times may be out of date."),
      ).not.toBeInTheDocument(),
    );
    expect(await screen.findByRole('link', { name: /Book 19:45.*CTS Central/ })).toHaveAttribute(
      'href',
      '/showtimes/st-open/seats',
    );
  });

  it('keeps loaded items and retries when loading the next page fails', async () => {
    let fail = true;
    const calls = stubFetch((url) => {
      if (url.searchParams.get('page') === '2') {
        if (fail) {
          return new Response(JSON.stringify({ success: false, code: 'X', message: 'err' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          });
        }
        return showtimePage([movieContextShowtimes[2]], { page: 2, totalPages: 2 });
      }
      return showtimePage([movieContextShowtimes[0]], { totalPages: 2 });
    });
    renderSelector(<ScreeningSelector movieId="m-1" />);

    const more = await screen.findByRole('button', { name: 'Load more showtimes' });
    fireEvent.click(more);
    expect(await screen.findByText("Couldn't load more showtimes.")).toBeInTheDocument();
    // page-1 items stay visible
    expect(screen.getByRole('heading', { name: 'CTS Central' })).toBeInTheDocument();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(
        showtimeCalls(calls).filter((u) => u.searchParams.get('page') === '2').length,
      ).toBeGreaterThanOrEqual(2);
    });
    expect(await screen.findByRole('heading', { name: 'CTS Riverside' })).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load more showtimes.")).not.toBeInTheDocument();
  });

  it('refetches when the tab becomes visible after >30s', async () => {
    const calls = stubFetch(() => showtimePage(movieContextShowtimes));
    renderSelector(<ScreeningSelector movieId="m-1" />);
    await screen.findByRole('heading', { name: 'CTS Central' });
    const before = showtimeCalls(calls).length;

    vi.setSystemTime(new Date(NOW.getTime() + 31_000));
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => expect(showtimeCalls(calls).length).toBeGreaterThan(before));
  });

  it('clears the boundary timer on unmount', async () => {
    const calls = stubFetch(() => showtimePage([A]));
    const { unmount } = renderSelector(<ScreeningSelector movieId="m-1" />);
    await screen.findByText(/Opens 15\/06\/2026 10:01/);
    const before = showtimeCalls(calls).length;

    unmount();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(showtimeCalls(calls).length).toBe(before);
  });
});

describe('ScreeningSelector — cinema list error', () => {
  it('shows an inline error with retry while showtimes keep working', async () => {
    let fail = true;
    stubFetch(
      () => showtimePage(movieContextShowtimes),
      () =>
        fail
          ? new Response(JSON.stringify({ success: false, code: 'X', message: 'err' }), {
              status: 500,
              headers: { 'content-type': 'application/json' },
            })
          : cinemasPage(),
    );
    renderSelector(<ScreeningSelector movieId="m-1" />);

    // showtimes still render
    expect(await screen.findByRole('heading', { name: 'CTS Central' })).toBeInTheDocument();
    expect(screen.getByText("Couldn't load cinemas.")).toBeInTheDocument();

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(screen.queryByText("Couldn't load cinemas.")).not.toBeInTheDocument(),
    );
    expect(await screen.findByRole('button', { name: /CTS Riverside/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /CTS Central/ })).toBeInTheDocument();
  });
});

describe('ScreeningSelector — chain-wide context', () => {
  it('requests chain-wide showtimes, groups by movie and splits sub-rows by cinema', async () => {
    const calls = stubFetch(() => showtimePage(movieContextShowtimes));
    renderSelector(<ScreeningSelector timeFilter />, '/showtimes');

    expect(await screen.findByRole('link', { name: 'Stellar Odyssey' })).toHaveAttribute(
      'href',
      '/movies/stellar-odyssey',
    );
    // chain-wide request: neither movieId nor cinemaId
    const first = showtimeCalls(calls)[0];
    expect(first.searchParams.get('movieId')).toBeNull();
    expect(first.searchParams.get('cinemaId')).toBeNull();
    expect(first.searchParams.get('showDate')).toBe(TODAY);
    // cinema filter is shown (catalog cinemas were fetched)
    expect(cinemaCalls(calls).length).toBeGreaterThan(0);
    // the same movie+version at two cinemas becomes two labelled sub-rows
    expect(
      screen.getByText(/CTS Central · 2D, STANDARD, English audio, Vietnamese subtitles/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/CTS Riverside · 2D, STANDARD, English audio, Vietnamese subtitles/),
    ).toBeInTheDocument();
    // aria-label context carries movie + cinema
    expect(
      screen.getByRole('link', { name: /Book 19:45, Room 5.*Stellar Odyssey, CTS Riverside/ }),
    ).toBeInTheDocument();
  });

  it('sends cinemaId when the cinema filter is set and keeps version-only labels', async () => {
    const calls = stubFetch((url) =>
      url.searchParams.get('cinemaId') === CINEMA_B.id
        ? showtimePage([movieContextShowtimes[2]])
        : showtimePage(movieContextShowtimes),
    );
    renderSelector(<ScreeningSelector timeFilter />, '/showtimes');
    await screen.findByText(/CTS Central · 2D, STANDARD, English audio, Vietnamese subtitles/);

    fireEvent.click(screen.getByRole('combobox', { name: 'Cinema' }));
    fireEvent.click(await screen.findByRole('option', { name: 'CTS Riverside' }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('cinemaId')).toBe(CINEMA_B.id);
      expect(last.searchParams.get('movieId')).toBeNull();
    });
    // cinema already known from the filter: labels stay version-only
    expect(
      await screen.findByText(/2D, STANDARD, English audio, Vietnamese subtitles/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/CTS Riverside · 2D, STANDARD/)).not.toBeInTheDocument();
  });

  it('selecting Late night sends timeFrom=22:00&timeTo=05:00 and renders a 00:30 showtime', async () => {
    const lateShowtime = makeShowtime({
      id: 'st-0030',
      showDate: TODAY,
      startAt: '2026-06-16T00:30:00+07:00',
      endAt: '2026-06-16T02:30:00+07:00',
      salesCloseAt: '2026-06-16T00:20:00+07:00',
    });
    const calls = stubFetch((url) =>
      url.searchParams.get('timeFrom') === '22:00'
        ? showtimePage([lateShowtime])
        : showtimePage(movieContextShowtimes),
    );
    renderSelector(<ScreeningSelector timeFilter />, '/showtimes');
    await screen.findByText(/CTS Central · 2D, STANDARD, English audio, Vietnamese subtitles/);

    fireEvent.click(screen.getByRole('combobox', { name: 'Time' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Late night (after 22:00)' }));
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('timeFrom')).toBe('22:00');
      expect(last.searchParams.get('timeTo')).toBe('05:00');
    });
    expect(await screen.findByText('00:30')).toBeInTheDocument();
  });

  it('hides the time filter in movie context even when the URL has time=', async () => {
    const calls = stubFetch(() => showtimePage(movieContextShowtimes));
    renderSelector(<ScreeningSelector movieId="m-1" />, '/movies/stellar-odyssey?time=late');
    await screen.findByRole('heading', { name: 'CTS Central' });
    expect(screen.queryByRole('combobox', { name: 'Time' })).not.toBeInTheDocument();
    expect(showtimeCalls(calls)[0].searchParams.get('timeFrom')).toBeNull();
  });

  it('ignores dimension and experience URL params in movie context', async () => {
    const calls = stubFetch(() => showtimePage(movieContextShowtimes));
    renderSelector(
      <ScreeningSelector movieId="m-1" />,
      '/movies/stellar-odyssey?date=2026-06-15&dimension=3D&experience=IMAX',
    );
    await screen.findByRole('heading', { name: 'CTS Central' });
    expect(showtimeCalls(calls)[0].searchParams.get('dimension')).toBeNull();
    expect(showtimeCalls(calls)[0].searchParams.get('experience')).toBeNull();
  });

  it('restores filters on history back navigation', async () => {
    const calls = stubFetch(() => showtimePage(movieContextShowtimes));
    const { router } = renderSelector(<ScreeningSelector timeFilter />, '/showtimes');
    await screen.findByText(/CTS Central · 2D, STANDARD, English audio, Vietnamese subtitles/);

    fireEvent.click(screen.getByRole('combobox', { name: 'Cinema' }));
    fireEvent.click(await screen.findByRole('option', { name: 'CTS Riverside' }));
    await waitFor(() =>
      expect(showtimeCalls(calls).at(-1)!.searchParams.get('cinemaId')).toBe(CINEMA_B.id),
    );
    fireEvent.click(screen.getByRole('combobox', { name: 'Time' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Late night (after 22:00)' }));
    await waitFor(() =>
      expect(showtimeCalls(calls).at(-1)!.searchParams.get('timeFrom')).toBe('22:00'),
    );

    // Back: cinema stays, time cleared
    await router.navigate(-1);
    await waitFor(() => {
      const last = showtimeCalls(calls).at(-1)!;
      expect(last.searchParams.get('cinemaId')).toBe(CINEMA_B.id);
      expect(last.searchParams.get('timeFrom')).toBeNull();
    });
    expect(router.state.location.search).toContain(`cinema=${CINEMA_B.id}`);
    expect(router.state.location.search).not.toContain('time=');

    // Back again: no cinema either
    await router.navigate(-1);
    await waitFor(() =>
      expect(showtimeCalls(calls).at(-1)!.searchParams.get('cinemaId')).toBeNull(),
    );
  });

  it('does not keep stale showtimes when the cinema filter changes', async () => {
    const calls = stubFetch((url) =>
      url.searchParams.get('cinemaId') === CINEMA_B.id
        ? showtimePage([movieContextShowtimes[2]])
        : showtimePage(movieContextShowtimes.slice(0, 2)),
    );
    renderSelector(<ScreeningSelector timeFilter />, '/showtimes');
    expect(
      await screen.findByRole('link', { name: /Book 19:45, Room 2.*CTS Central/ }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('combobox', { name: 'Cinema' }));
    fireEvent.click(await screen.findByRole('option', { name: 'CTS Riverside' }));

    // Old cinema's times disappear, only the new cinema's stay
    expect(
      await screen.findByRole('link', { name: /Book 19:45, Room 5.*CTS Riverside/ }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /Book.*CTS Central/ })).not.toBeInTheDocument(),
    );
    const settled = showtimeCalls(calls).length;
    // no request loop after settling
    await vi.advanceTimersByTimeAsync(5_000);
    expect(showtimeCalls(calls).length).toBe(settled);
  });

  it('passes an unknown cinema id to the API and shows the empty state with Clear filters', async () => {
    const unknown = '99999999-9999-4999-8999-999999999999';
    const calls = stubFetch(() => showtimePage([]));
    const { router } = renderSelector(
      <ScreeningSelector timeFilter />,
      `/showtimes?cinema=${unknown}`,
    );
    expect(await screen.findByText('No showtimes on this date.')).toBeInTheDocument();
    expect(showtimeCalls(calls)[0].searchParams.get('cinemaId')).toBe(unknown);
    // URL is not rewritten
    expect(router.state.location.search).toContain(`cinema=${unknown}`);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
  });
});

it.each([-10, 10])(
  'uses the server cutoff in the selector with %i minutes of clock skew',
  async (skew) => {
    vi.setSystemTime(NOW.getTime() + skew * 60_000);
    const show = makeShowtime({
      id: 'clock',
      orderCreationDeadline: new Date(NOW.getTime() + 60_000).toISOString(),
    });
    stubFetch(() => showtimePage([show], {}, new Date(Date.now() - skew * 60_000)));
    renderSelector(<ScreeningSelector movieId="m-1" />);
    expect(await screen.findByRole('link', { name: /^Book / })).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(61_000);
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /^Book / })).not.toBeInTheDocument(),
    );
  },
);
