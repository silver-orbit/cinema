import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReportOverviewDto, ReportOverviewResponse } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { ReportsPage } from '@/features/reports/reports-page';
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

function stubReportsFetch(overviewHandler?: (url: URL) => Response | Promise<Response>) {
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
      ]);
    }

    if (url.pathname === '/api/v1/admin/reports/overview') {
      if (overviewHandler) return overviewHandler(url);
      return jsonResponse(overviewResponse(makeOverview()));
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

describe('ReportsPage (#223 overview)', () => {
  it('renders KPIs, revenue breakdown without hardcoded 20%, daily charts, and null-day gap for admin', async () => {
    const fetchSpy = stubReportsFetch();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-12-18&to=2026-12-19',
    });

    expect(await screen.findByRole('heading', { name: 'Reports' })).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: /Revenue over 2 days/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Tickets sold over 2 days/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Occupancy over 2 days/i })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Revenue data' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Tickets sold data' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Occupancy data' })).toBeInTheDocument();

    expect(screen.getByText(/Retained \(cancellation fee\):/i)).toBeInTheDocument();
    expect(screen.queryByText(/20% cancellation fee/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Fixture data/i)).not.toBeInTheDocument();

    // Null day is rendered as "No screenings" rather than 0.
    expect(screen.getAllByText('No screenings').length).toBeGreaterThan(0);
    expect(screen.getByText('+25% vs prior period')).toBeInTheDocument();

    const overviewCall = fetchSpy.mock.calls.find(([u]) =>
      String(u).includes('/api/v1/admin/reports/overview'),
    );
    expect(overviewCall).toBeDefined();
    const params = new URL(String(overviewCall![0]), 'http://localhost').searchParams;
    expect(params.get('from')).toBe('2026-12-18');
    expect(params.get('to')).toBe('2026-12-19');
  });

  it('hides the cinema filter for a manager and omits URL cinemaId from the API request', async () => {
    useSessionMock.mockReturnValue({ user: manager, status: 'authenticated' });
    const fetchSpy = stubReportsFetch();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithProviders(<ReportsPage />, {
      path: `/admin/reports?cinemaId=${CINEMA_B.id}`,
    });

    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Cinema' })).not.toBeInTheDocument();

    await waitFor(() => {
      const overviewCall = fetchSpy.mock.calls.find(([u]) =>
        String(u).includes('/api/v1/admin/reports/overview'),
      );
      expect(overviewCall).toBeDefined();
      expect(
        new URL(String(overviewCall![0]), 'http://localhost').searchParams.has('cinemaId'),
      ).toBe(false);
    });
  });

  it('updates URL and refetches when the movie filter changes', async () => {
    const fetchSpy = stubReportsFetch();
    vi.stubGlobal('fetch', fetchSpy);

    const { router } = renderWithProviders(<ReportsPage />, { path: '/admin/reports' });
    const movieSelect = await screen.findByRole('combobox', { name: 'Movie' });
    fireEvent.click(movieSelect);
    fireEvent.click(await screen.findByRole('option', { name: MOVIE_A.title }));

    await waitFor(() => {
      expect(router.state.location.search).toContain(`movieId=${MOVIE_A.id}`);
      const urls = fetchSpy.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes('/api/v1/admin/reports/overview'));
      expect(
        urls.some((u) => new URL(u, 'http://localhost').searchParams.get('movieId') === MOVIE_A.id),
      ).toBe(true);
    });
  });

  it('marks every overview figure as busy while a new filter loads', async () => {
    let finish = () => {};
    vi.stubGlobal(
      'fetch',
      stubReportsFetch((url) => {
        const response = jsonResponse(overviewResponse(makeOverview()));
        if (!url.searchParams.has('movieId')) return response;
        return new Promise((resolve) => {
          finish = () => resolve(response);
        });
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

  it('distinguishes all-zero period from no-data period and handles null previous summary', async () => {
    vi.stubGlobal(
      'fetch',
      stubReportsFetch(() =>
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
      ),
    );

    const { unmount } = renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-12-18&to=2026-12-18',
    });

    expect((await screen.findAllByText('No prior period data')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('0%').length).toBeGreaterThan(0);
    expect(screen.queryByText('No data')).not.toBeInTheDocument();
    unmount();

    vi.stubGlobal(
      'fetch',
      stubReportsFetch(() =>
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
      ),
    );

    renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-12-18&to=2026-12-18',
    });
    expect((await screen.findAllByText('No data')).length).toBe(5);
  });

  it('blocks date ranges over 31 days before calling the overview API', async () => {
    const fetchSpy = stubReportsFetch();
    vi.stubGlobal('fetch', fetchSpy);

    renderWithProviders(<ReportsPage />, {
      path: '/admin/reports?from=2026-11-01&to=2026-12-05',
    });

    expect(await screen.findByText('Date range is limited to 31 days.')).toBeInTheDocument();
    expect(screen.getByText('Invalid date range')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(
      fetchSpy.mock.calls.some(([u]) => String(u).includes('/api/v1/admin/reports/overview')),
    ).toBe(false);
  });

  it('shows an error alert when the overview API fails, keeps filters usable, and recovers on Try again', async () => {
    let failedOnce = false;
    vi.stubGlobal(
      'fetch',
      stubReportsFetch(() => {
        if (!failedOnce) {
          failedOnce = true;
          return jsonResponse(
            { success: false, code: 'INTERNAL_ERROR', message: 'Overview failed' },
            500,
          );
        }
        return jsonResponse(overviewResponse(makeOverview()));
      }),
    );

    renderWithProviders(<ReportsPage />, { path: '/admin/reports' });

    expect(await screen.findByText('Could not load the overview report')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Movie' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('img', { name: /Revenue over 2 days/i })).toBeInTheDocument();
  });
});
