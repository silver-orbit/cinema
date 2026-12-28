import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CinemaReportItemDto,
  ConcessionReportItemDto,
  MovieReportItemDto,
  ReportOverviewDto,
  ReportOverviewResponse,
  TimeSlotReportItemDto,
} from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { ReportsPage } from '@/features/reports/reports-page';
import { MOVIE_REPORT_PAGE_SIZE } from '@/features/reports/reports.search';
import { setAppLanguage } from '@/i18n';
import { renderWithProviders } from '../../render';
import {
  adminUser,
  jsonResponse,
  managerUser,
  page,
} from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const CINEMA_A = { id: 'c0000000-0000-4000-8000-000000000001', name: 'CTS Nguyen Hue' };
const CINEMA_B = { id: 'c0000000-0000-4000-8000-000000000002', name: 'CTS Landmark' };
const MOVIE_A = {
  id: 'a0000000-0000-4000-8000-000000000001',
  title: 'Stellar Odyssey',
  posterUrl: 'https://cdn.example/stellar.jpg',
};
const MOVIE_ZERO = {
  id: 'a0000000-0000-4000-8000-000000000002',
  title: 'Silent Screening',
  posterUrl: null,
};
const manager: SessionUser = { ...managerUser, cinemaId: CINEMA_A.id };

function makeOverview(overrides: Partial<ReportOverviewDto> = {}): ReportOverviewDto {
  return {
    summary: {
      revenue: 12500000,
      ticketRevenue: 9800000,
      concessionRevenue: 2650000,
      retainedRevenue: 50000,
      ticketsSold: 120,
      seatsSold: 131,
      capacity: 640,
      occupancyRate: 0.2047,
      paidOrders: 58,
      cancelledOrders: 2,
    },
    previous: {
      from: '2026-12-11',
      to: '2026-12-17',
      summary: {
        revenue: 10000000,
        ticketRevenue: 8000000,
        concessionRevenue: 2000000,
        retainedRevenue: 0,
        ticketsSold: 100,
        seatsSold: 108,
        capacity: 640,
        occupancyRate: 0.1688,
        paidOrders: 50,
        cancelledOrders: 0,
      },
    },
    byDay: [
      {
        date: '2026-12-18',
        revenue: 1800000,
        ticketsSold: 18,
        capacity: 90,
        occupancyRate: 0.2111,
      },
      {
        date: '2026-12-19',
        revenue: null,
        ticketsSold: null,
        capacity: null,
        occupancyRate: null,
      },
    ],
    ...overrides,
  };
}

function overviewResponse(data: ReportOverviewDto): ReportOverviewResponse {
  return {
    success: true,
    data,
    message: 'OK',
    timestamp: '2026-12-26T12:00:00.000Z',
  };
}

const SAMPLE_MOVIES: MovieReportItemDto[] = [
  {
    movieId: MOVIE_A.id,
    movieTitle: MOVIE_A.title,
    posterUrl: MOVIE_A.posterUrl,
    showtimeCount: 12,
    revenue: 8200000,
    ticketsSold: 80,
    occupancyRate: 0.31,
  },
  {
    movieId: MOVIE_ZERO.id,
    movieTitle: MOVIE_ZERO.title,
    posterUrl: null,
    showtimeCount: 3,
    revenue: 0,
    ticketsSold: 0,
    occupancyRate: 0,
  },
];

const SAMPLE_CINEMAS: CinemaReportItemDto[] = [
  {
    cinemaId: CINEMA_A.id,
    cinemaName: CINEMA_A.name,
    showtimeCount: 20,
    revenue: 7400000,
    ticketsSold: 71,
    occupancyRate: 0.28,
  },
  {
    cinemaId: CINEMA_B.id,
    cinemaName: CINEMA_B.name,
    showtimeCount: 4,
    revenue: 0,
    ticketsSold: 0,
    occupancyRate: 0,
  },
];

const SAMPLE_TIME_SLOTS: TimeSlotReportItemDto[] = [
  { weekday: 6, slot: 'evening', showtimeCount: 8, ticketsSold: 64, occupancyRate: 0.62 },
  { weekday: 1, slot: 'morning', showtimeCount: 2, ticketsSold: 0, occupancyRate: 0 },
];

const SAMPLE_CONCESSIONS: ConcessionReportItemDto[] = [
  {
    concessionId: 'bb000000-0000-4000-8000-000000000001',
    name: 'Popcorn L',
    quantity: 45,
    revenue: 2250000,
  },
  {
    concessionId: 'bb000000-0000-4000-8000-000000000002',
    name: 'Gift combo',
    quantity: 9,
    revenue: 4500000,
  },
];

type ReportFetchOverrides = {
  overview?: (url: URL) => Response | Promise<Response>;
  movies?: (url: URL) => Response | Promise<Response>;
  cinemas?: (url: URL) => Response | Promise<Response>;
  timeSlots?: (url: URL) => Response | Promise<Response>;
  concessions?: (url: URL) => Response | Promise<Response>;
};

function stubAllReportsFetch(overrides: ReportFetchOverrides = {}) {
  return vi.fn(async (input: string | URL | Request) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, 'http://localhost');

    if (url.pathname === '/api/v1/admin/cinemas') {
      return page(
        [CINEMA_A, CINEMA_B].map((c) => ({
          id: c.id,
          name: c.name,
          slug: c.name.toLowerCase().replaceAll(' ', '-'),
          status: 'active',
        })),
      );
    }

    if (url.pathname === '/api/v1/admin/movies') {
      return page([
        {
          id: MOVIE_A.id,
          title: MOVIE_A.title,
          slug: 'stellar-odyssey',
          posterUrl: MOVIE_A.posterUrl,
          status: 'now_showing',
        },
        {
          id: MOVIE_ZERO.id,
          title: MOVIE_ZERO.title,
          slug: 'silent-screening',
          posterUrl: null,
          status: 'now_showing',
        },
      ]);
    }

    if (url.pathname === '/api/v1/admin/reports/overview') {
      if (overrides.overview) return overrides.overview(url);
      return jsonResponse(overviewResponse(makeOverview()));
    }

    if (url.pathname === '/api/v1/admin/reports/movies') {
      if (overrides.movies) return overrides.movies(url);
      const reqPage = Number(url.searchParams.get('page')) || 1;
      const limit = Number(url.searchParams.get('limit')) || MOVIE_REPORT_PAGE_SIZE;
      return jsonResponse({
        success: true,
        data: SAMPLE_MOVIES,
        meta: {
          total: SAMPLE_MOVIES.length,
          page: reqPage,
          limit,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: reqPage > 1,
        },
        message: 'OK',
        timestamp: '2026-12-26T12:00:00.000Z',
      });
    }

    if (url.pathname === '/api/v1/admin/reports/cinemas') {
      if (overrides.cinemas) return overrides.cinemas(url);
      return jsonResponse({
        success: true,
        data: SAMPLE_CINEMAS,
        message: 'OK',
        timestamp: '2026-12-26T12:00:00.000Z',
      });
    }

    if (url.pathname === '/api/v1/admin/reports/time-slots') {
      if (overrides.timeSlots) return overrides.timeSlots(url);
      return jsonResponse({
        success: true,
        data: SAMPLE_TIME_SLOTS,
        message: 'OK',
        timestamp: '2026-12-26T12:00:00.000Z',
      });
    }

    if (url.pathname === '/api/v1/admin/reports/concessions') {
      if (overrides.concessions) return overrides.concessions(url);
      return jsonResponse({
        success: true,
        data: SAMPLE_CONCESSIONS,
        message: 'OK',
        timestamp: '2026-12-26T12:00:00.000Z',
      });
    }

    return jsonResponse({ success: false, code: 'NOT_FOUND', message: 'Not found' }, 404);
  });
}

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('ReportsPage (#223 + #303)', () => {
  it('renders overview, all 4 breakdown sections, zero-sales items, empty vs 0% time slots, and sr-only tables for admin', async () => {
    vi.stubGlobal('fetch', stubAllReportsFetch());

    renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-12-18&to=2026-12-19',
    });

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Movie rankings' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cinema comparison' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Occupancy by time slot' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Top concessions' })).toBeInTheDocument();

    // No fixture text or hardcoded 20% cancellation fee label.
    expect(screen.queryByText(/Fixture data/i)).not.toBeInTheDocument();
    expect(await screen.findByText(/Retained \(cancellation fee\):/i)).toBeInTheDocument();
    expect(screen.queryByText(/20% cancellation fee/i)).not.toBeInTheDocument();

    // Movies & cinemas with screenings but 0 sales still appear with value 0.
    const movieTable = await screen.findByRole('table', { name: 'Movie rankings' });
    expect(within(movieTable).getByText('Stellar Odyssey')).toBeInTheDocument();
    expect(within(movieTable).getByText('Silent Screening')).toBeInTheDocument();
    expect(within(movieTable).getByText('0%')).toBeInTheDocument();

    const cinemaTable = screen.getByRole('table', { name: 'Cinema comparison table' });
    expect(within(cinemaTable).getByText('CTS Nguyen Hue')).toBeInTheDocument();
    expect(within(cinemaTable).getByText('CTS Landmark')).toBeInTheDocument();
    expect(within(cinemaTable).getByText('0%')).toBeInTheDocument();

    const cinemaBars = screen
      .getByRole('img', { name: /^Cinema comparison bar chart/ })
      .querySelectorAll<HTMLElement>('[style]');
    expect([...cinemaBars].map((bar) => bar.style.width)).toEqual(['100%', '0%']);

    // Time-slot heatmap distinguishes screened 0% slot from unscreened empty slots.
    const heatmap = await screen.findByRole('table', {
      name: 'Occupancy by weekday and time slot',
    });
    expect(
      screen.getByRole('region', { name: 'Occupancy table by weekday and time slot' }),
    ).toHaveAttribute('tabindex', '0');
    expect(heatmap.querySelectorAll('td[data-kind="screened"]')).toHaveLength(2);
    expect(heatmap.querySelectorAll('td[data-kind="empty"]')).toHaveLength(26);
    expect(within(heatmap).getByText('62%')).toBeInTheDocument();
    expect(within(heatmap).getByText('0%')).toBeInTheDocument();

    // Companion screen-reader tables for bar charts + top concessions table.
    expect(screen.getByRole('table', { name: 'Cinema comparison chart data' })).toBeInTheDocument();
    // Concessions rank by quantity, so the bars follow quantity and revenue is a detail.
    const concessionData = screen.getByRole('table', { name: 'Top concessions chart data' });
    const popcorn = within(concessionData).getByText('Popcorn L').closest('tr');
    expect(popcorn).toHaveTextContent('45 sold');
    expect(popcorn).toHaveTextContent('2.250.000');
    const concessionBars = screen
      .getByRole('img', { name: /^Top concessions bar chart/ })
      .querySelectorAll<HTMLElement>('[style]');
    expect([...concessionBars].map((bar) => bar.style.width)).toEqual(['100%', '20%']);
    expect(
      within(screen.getByRole('table', { name: 'Top concessions table' })).getByText('Popcorn L'),
    ).toBeInTheDocument();
  });

  it('hides cinema comparison for manager and never calls /admin/reports/cinemas', async () => {
    useSessionMock.mockReturnValue({ user: manager, status: 'authenticated' });
    const fetchSpy = stubAllReportsFetch();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithProviders(<ReportsPage />, {
      path: `/admin/reports?cinemaId=${CINEMA_B.id}`,
    });

    expect(await screen.findByRole('heading', { name: 'Movie rankings' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Cinema' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cinema comparison' })).not.toBeInTheDocument();

    await waitFor(() => {
      const reportUrls = fetchSpy.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes('/api/v1/admin/reports/'));
      expect(reportUrls.length).toBeGreaterThanOrEqual(4);
      expect(reportUrls.some((u) => u.includes('/admin/reports/cinemas'))).toBe(false);
      for (const u of reportUrls) {
        expect(new URL(u, 'http://localhost').searchParams.has('cinemaId')).toBe(false);
      }
    });
  });

  it('sorts and paginates movie rankings via URL and resets moviePage when switching cinema or movie back to All', async () => {
    const pagedMovies = Array.from({ length: 12 }, (_, idx) => ({
      movieId: `a0000000-0000-4000-8000-0000000000${String(idx + 1).padStart(2, '0')}`,
      movieTitle: `Movie ${idx + 1}`,
      posterUrl: null,
      showtimeCount: 5,
      revenue: (12 - idx) * 100000,
      ticketsSold: 12 - idx,
      occupancyRate: 0.4,
    }));

    const fetchSpy = stubAllReportsFetch({
      movies: (url) => {
        const reqPage = Number(url.searchParams.get('page')) || 1;
        const limit = Number(url.searchParams.get('limit')) || MOVIE_REPORT_PAGE_SIZE;
        const start = (reqPage - 1) * limit;
        return jsonResponse({
          success: true,
          data: pagedMovies.slice(start, start + limit),
          meta: {
            total: pagedMovies.length,
            page: reqPage,
            limit,
            totalPages: 2,
            hasNextPage: reqPage < 2,
            hasPreviousPage: reqPage > 1,
          },
          message: 'OK',
          timestamp: '2026-12-26T12:00:00.000Z',
        });
      },
    });
    vi.stubGlobal('fetch', fetchSpy);

    const { router } = renderWithProviders(<ReportsPage />, {
      path: `/admin/reports?movieId=${MOVIE_A.id}&moviePage=2`,
    });

    expect(await screen.findByText('Movie 11')).toBeInTheDocument();

    // Changing movie filter back to "All movies" must reset moviePage to 1.
    fireEvent.click(screen.getByRole('combobox', { name: 'Movie' }));
    fireEvent.click(await screen.findByRole('option', { name: 'All movies' }));

    await waitFor(() => {
      expect(router.state.location.search).not.toContain('movieId=');
      expect(router.state.location.search).not.toContain('moviePage=');
    });
    expect(await screen.findByText('Movie 1')).toBeInTheDocument();

    // Paginating to page 2 updates URL and fetches page=2.
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(router.state.location.search).toContain('moviePage=2'));
    expect(await screen.findByText('Movie 11')).toBeInTheDocument();

    // Changing sort updates movieSort and resets moviePage to 1.
    fireEvent.click(screen.getByRole('combobox', { name: 'Sort by' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Tickets sold' }));

    await waitFor(() => {
      expect(router.state.location.search).toContain('movieSort=ticketsSold');
      expect(router.state.location.search).not.toContain('moviePage=');
      const movieUrls = fetchSpy.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes('/api/v1/admin/reports/movies'));
      expect(
        movieUrls.some(
          (u) =>
            new URL(u, 'http://localhost').searchParams.get('sort') === 'ticketsSold' &&
            new URL(u, 'http://localhost').searchParams.get('page') === '1',
        ),
      ).toBe(true);
    });
  });

  it('goes to the last movie page when the URL asks for one past the end', async () => {
    vi.stubGlobal('fetch', stubAllReportsFetch());
    const { router } = renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?moviePage=99',
    });

    await waitFor(() => expect(router.state.location.search).not.toContain('moviePage='));
    expect(
      await within(await screen.findByRole('table', { name: 'Movie rankings' })).findByText(
        MOVIE_A.title,
      ),
    ).toBeInTheDocument();
  });

  it('updates the URL and refetches every report when the movie filter changes', async () => {
    const fetchSpy = stubAllReportsFetch();
    vi.stubGlobal('fetch', fetchSpy);

    const { router } = renderWithProviders(<ReportsPage />, { path: '/admin/reports' });
    fireEvent.click(await screen.findByRole('combobox', { name: 'Movie' }));
    fireEvent.click(await screen.findByRole('option', { name: MOVIE_A.title }));

    await waitFor(() => {
      expect(router.state.location.search).toContain(`movieId=${MOVIE_A.id}`);
      const filtered = fetchSpy.mock.calls
        .map(([u]) => new URL(String(u), 'http://localhost'))
        .filter((url) => url.searchParams.get('movieId') === MOVIE_A.id)
        .map((url) => url.pathname.replace('/api/v1/admin/reports/', ''));
      expect(filtered.sort()).toEqual([
        'cinemas',
        'concessions',
        'movies',
        'overview',
        'time-slots',
      ]);
    });
  });

  it('distinguishes all-zero period from no-data period and handles null previous summary', async () => {
    vi.stubGlobal(
      'fetch',
      stubAllReportsFetch({
        overview: () =>
          jsonResponse(
            overviewResponse({
              summary: {
                revenue: 0,
                ticketRevenue: 0,
                concessionRevenue: 0,
                retainedRevenue: 0,
                ticketsSold: 0,
                seatsSold: 0,
                capacity: 120,
                occupancyRate: 0,
                paidOrders: 0,
                cancelledOrders: 0,
              },
              previous: { from: '2026-12-11', to: '2026-12-17', summary: null },
              byDay: [
                { date: '2026-12-18', revenue: 0, ticketsSold: 0, capacity: 120, occupancyRate: 0 },
              ],
            }),
          ),
      }),
    );

    const { unmount } = renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-12-18&to=2026-12-18',
    });

    expect((await screen.findAllByText('No prior period data')).length).toBeGreaterThan(0);
    const byDay = screen.getByRole('table', { name: 'Revenue by day' });
    expect(within(byDay).getByText('0%')).toBeInTheDocument();
    expect(screen.queryByText('No data')).not.toBeInTheDocument();
    unmount();

    vi.stubGlobal(
      'fetch',
      stubAllReportsFetch({
        overview: () =>
          jsonResponse(
            overviewResponse({
              summary: null,
              previous: { from: '2026-12-11', to: '2026-12-17', summary: null },
              byDay: [
                {
                  date: '2026-12-18',
                  revenue: null,
                  ticketsSold: null,
                  capacity: null,
                  occupancyRate: null,
                },
              ],
            }),
          ),
      }),
    );

    renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-12-18&to=2026-12-18',
    });
    expect((await screen.findAllByText('No data')).length).toBe(5);
  });

  it('marks every overview figure as busy while a new filter loads', async () => {
    let finish = () => {};
    vi.stubGlobal(
      'fetch',
      stubAllReportsFetch({
        overview: (url) => {
          const response = jsonResponse(overviewResponse(makeOverview()));
          if (!url.searchParams.has('movieId')) return response;
          return new Promise((resolve) => {
            finish = () => resolve(response);
          });
        },
      }),
    );

    renderWithProviders(<ReportsPage />, { path: '/admin/reports' });
    await screen.findByText('+25% vs prior period');
    const figures = () => [
      screen.getByText('+25% vs prior period'),
      screen.getByText(/^Compared with/),
      screen.getByRole('img', { name: /Revenue over 2 days/i }),
      screen.getByRole('table', { name: 'Revenue by day' }),
    ];
    for (const figure of figures()) expect(figure.closest('[aria-busy="true"]')).toBeNull();

    fireEvent.click(screen.getByRole('combobox', { name: 'Movie' }));
    fireEvent.click(await screen.findByRole('option', { name: MOVIE_A.title }));
    await waitFor(() => {
      for (const figure of figures()) expect(figure.closest('[aria-busy="true"]')).not.toBeNull();
    });

    finish();
    await waitFor(() => {
      for (const figure of figures()) expect(figure.closest('[aria-busy="true"]')).toBeNull();
    });
  });

  it('marks each breakdown section as busy until its own report loads', async () => {
    const finish: Record<string, () => void> = {};
    const holdFiltered = (name: string, data: unknown) => (url: URL) => {
      const response = jsonResponse({
        success: true,
        data,
        meta: { total: 2, page: 1, limit: MOVIE_REPORT_PAGE_SIZE, totalPages: 1 },
      });
      if (!url.searchParams.has('movieId')) return response;
      return new Promise<Response>((resolve) => {
        finish[name] = () => resolve(response);
      });
    };
    vi.stubGlobal(
      'fetch',
      stubAllReportsFetch({
        movies: holdFiltered('Movie rankings', SAMPLE_MOVIES),
        cinemas: holdFiltered('Cinema comparison table', SAMPLE_CINEMAS),
        timeSlots: holdFiltered('Occupancy by weekday and time slot', SAMPLE_TIME_SLOTS),
        concessions: holdFiltered('Top concessions table', SAMPLE_CONCESSIONS),
      }),
    );

    renderWithProviders(<ReportsPage />, { path: '/admin/reports' });
    await screen.findByRole('table', { name: 'Occupancy by weekday and time slot' });
    const names = [
      'Movie rankings',
      'Cinema comparison table',
      'Occupancy by weekday and time slot',
      'Top concessions table',
    ];
    const busyNames = () =>
      names.filter((name) => screen.getByRole('table', { name }).closest('[aria-busy="true"]'));
    await waitFor(() => expect(busyNames()).toEqual([]));

    fireEvent.click(screen.getByRole('combobox', { name: 'Movie' }));
    fireEvent.click(await screen.findByRole('option', { name: MOVIE_A.title }));
    await waitFor(() => expect(busyNames()).toEqual(names));

    finish['Movie rankings']();
    await waitFor(() => expect(busyNames()).toEqual(names.slice(1)));
  });

  it('keeps other report sections visible when one breakdown API fails and lets that section retry independently', async () => {
    let failConcessions = true;
    vi.stubGlobal(
      'fetch',
      stubAllReportsFetch({
        concessions: () => {
          if (failConcessions) {
            failConcessions = false;
            return jsonResponse(
              { success: false, code: 'INTERNAL_ERROR', message: 'Concessions timeout' },
              500,
            );
          }
          return jsonResponse({
            success: true,
            data: SAMPLE_CONCESSIONS,
            message: 'OK',
            timestamp: '2026-12-26T12:00:00.000Z',
          });
        },
      }),
    );

    renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-12-18&to=2026-12-19',
    });

    // Concessions shows its error with an independent retry button.
    expect(await screen.findByText('Could not load concessions report')).toBeInTheDocument();

    // Overview, Movie rankings, Cinema comparison, and Time slots all remain visible.
    expect(await screen.findByRole('img', { name: /Revenue over 2 days/i })).toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'Movie rankings' })).getByText('Stellar Odyssey'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'Cinema comparison table' })).getByText(
        'CTS Nguyen Hue',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('table', { name: 'Occupancy by weekday and time slot' }),
    ).toBeInTheDocument();

    // Clicking Try again on the concessions alert recovers just that section.
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await within(await screen.findByRole('table', { name: 'Top concessions table' })).findByText(
        'Popcorn L',
      ),
    ).toBeInTheDocument();
  });

  it('blocks date ranges over 31 days before calling any report API', async () => {
    const fetchSpy = stubAllReportsFetch();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-11-01&to=2026-12-05',
    });

    expect(await screen.findByText('Date range is limited to 31 days.')).toBeInTheDocument();
    expect(screen.getByText('Invalid date range')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes('/api/v1/admin/reports/'))).toBe(
      false,
    );
  });

  it('shows an error alert when the overview API fails, keeps filters usable, and recovers on Try again', async () => {
    let failedOnce = false;
    vi.stubGlobal(
      'fetch',
      stubAllReportsFetch({
        overview: () => {
          if (!failedOnce) {
            failedOnce = true;
            return jsonResponse(
              { success: false, code: 'INTERNAL_ERROR', message: 'Overview failed' },
              500,
            );
          }
          return jsonResponse(overviewResponse(makeOverview()));
        },
      }),
    );

    renderWithProviders(<ReportsPage />, { path: '/admin/reports' });

    expect(await screen.findByText('Could not load the overview report')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Movie' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('img', { name: /Revenue over 2 days/i })).toBeInTheDocument();
  });

  it('shows the report in Vietnamese and translates loaded charts and tables when the language changes', async () => {
    await setAppLanguage('vi');
    vi.stubGlobal('fetch', stubAllReportsFetch());
    renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-12-18&to=2026-12-19',
    });

    expect(await screen.findByText('+25% so với kỳ trước')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Báo cáo' })).toBeInTheDocument();
    expect(screen.getByText('131 chỗ · +20% so với kỳ trước')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Doanh thu trong 2 ngày' })).toHaveTextContent('2 Tr');
    const chartData = screen.getByRole('table', { name: 'Số liệu Doanh thu' });
    expect(within(chartData).getByText('19/12/2026')).toBeInTheDocument();
    expect(within(chartData).getByText('Không có suất chiếu')).toBeInTheDocument();
    const byDay = screen.getByRole('table', { name: 'Doanh thu theo ngày' });
    expect(within(byDay).getByRole('columnheader', { name: 'Vé đã bán' })).toBeInTheDocument();
    const heatmap = await screen.findByRole('table', {
      name: 'Tỉ lệ lấp đầy theo thứ và khung giờ',
    });
    expect(within(heatmap).getByText('T2')).toBeInTheDocument();
    expect(within(heatmap).getByText('CN')).toBeInTheDocument();
    expect(
      within(heatmap).getByTitle('Tối Thứ Bảy: lấp đầy 62% (64 vé, 8 suất chiếu)'),
    ).toBeInTheDocument();
    const cinemaBars = await screen.findByRole('img', {
      name: 'Biểu đồ thanh So sánh các rạp, 2 mục',
    });
    expect(cinemaBars).toHaveTextContent('71 vé · lấp đầy 28%');

    await act(async () => {
      await setAppLanguage('en');
    });
    expect(screen.getByRole('img', { name: 'Revenue over 2 days' })).toHaveTextContent('2M');
    expect(within(byDay).getByRole('columnheader', { name: 'Tickets sold' })).toBeInTheDocument();
    expect(within(byDay).getByText('No screenings')).toBeInTheDocument();
    expect(cinemaBars).toHaveTextContent('71 tickets · 28% occupancy');
    expect(within(heatmap).getByText('Mon')).toBeInTheDocument();
  });
});
