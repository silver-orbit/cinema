import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import {
  fixtureNoDataRange,
  fixtureZeroRange,
  getReport,
  REPORT_MOVIES,
  type ReportFixtureOptions,
  type ReportQuery,
} from '@/features/reports/reports.fixture';
import { ReportsPage } from '@/features/reports/reports-page';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { createTestQueryClient } from '../../render';
import { adminUser, managerUser, page, stubFetch } from '../showtimes-admin/showtimes-admin.mocks';
import { FIXTURE_CINEMAS } from '@/features/orders-admin/orders.fixture';
import { formatCurrency } from '@/lib/format';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const reportSpy = vi.hoisted(() =>
  vi.fn<(q: ReportQuery, opts?: ReportFixtureOptions) => unknown>(),
);
vi.mock('@/features/reports/reports.fixture', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/reports/reports.fixture')>();
  reportSpy.mockImplementation(actual.getReport);
  return {
    ...actual,
    getReport: (q: ReportQuery, opts?: ReportFixtureOptions) => reportSpy(q, opts),
  };
});

const useSessionMock = vi.mocked(useSession);
const MANAGER_CINEMA = FIXTURE_CINEMAS[0];
const manager: SessionUser = { ...managerUser, cinemaId: MANAGER_CINEMA.id };

const cinemasPayload = () =>
  page(
    FIXTURE_CINEMAS.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.name.toLowerCase().replaceAll(' ', '-'),
      status: 'active',
    })),
  );
const moviesPayload = () =>
  page([{ id: 'aa000000-0000-4000-8000-000000000001', title: 'Stellar Odyssey' }]);

function renderPage(path = '/admin/reports') {
  const router = createMemoryRouter([{ path: '/admin/reports', element: <ReportsPage /> }], {
    initialEntries: [path],
  });
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function lastReportQuery(): ReportQuery {
  return reportSpy.mock.calls.at(-1)![0];
}

const range = () => {
  const today = businessToday();
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
  return { from, to: today };
};

beforeEach(() => {
  useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
  vi.stubGlobal(
    'fetch',
    stubFetch({
      'GET /api/v1/admin/cinemas': () => cinemasPayload(),
      'GET /api/v1/admin/movies': () => moviesPayload(),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('ReportsPage', () => {
  it('renders KPI cards and breakdown tables with the server summary values', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Reports' })).toBeInTheDocument();

    const expected = await getReport(range());
    expect(expected.summary).not.toBeNull();
    // formatCurrency emits a non-breaking space — match it via a regex.
    const vnd = new RegExp(
      expected.summary!.revenue.toLocaleString('vi-VN').replaceAll('.', '\\.') + '\\s*₫',
    );
    expect((await screen.findAllByText(vnd)).length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        `${expected.summary!.ordersCancelled} / ${expected.summary!.ordersRefunded}`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Revenue by day' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Revenue by movie' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Revenue over 7 days/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Revenue data' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Tickets sold data' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Occupancy data' })).toBeInTheDocument();
  });

  it('marks dates without screenings in the by-day table', async () => {
    // a range spanning the dataset edge mixes real days with no-screening days
    const edge = new Date(Date.parse(`${businessToday()}T00:00:00Z`) - 120 * 86400000)
      .toISOString()
      .slice(0, 10);
    const before = new Date(Date.parse(`${edge}T00:00:00Z`) - 3 * 86400000)
      .toISOString()
      .slice(0, 10);
    renderPage(`/admin/reports?from=${before}&to=${edge}`);

    const table = await screen.findByRole('table', { name: 'Revenue by day' });
    expect((await screen.findAllByText('No screenings')).length).toBeGreaterThan(0);
    expect(table.querySelectorAll('tbody tr').length).toBe(4);
  });

  it('updates the chart data when the movie filter changes', async () => {
    renderPage();
    await screen.findByRole('table', { name: 'Revenue data' });
    const expected = await getReport({ ...range(), movieId: REPORT_MOVIES[0].id });

    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Movie' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Stellar Odyssey' }));
    await waitFor(() => expect(lastReportQuery().movieId).toBe(REPORT_MOVIES[0].id));

    const fmtVnd = (v: number | null) => (v === null ? 'No screenings' : formatCurrency(v));
    await waitFor(() => {
      const rows = screen.getByRole('table', { name: 'Revenue data' }).querySelectorAll('tbody tr');
      expected.byDay.forEach((d, i) => {
        expect(rows[i].textContent).toContain(fmtVnd(d.revenue));
      });
    });
  });

  it('shows No data on every KPI when the range has no screenings', async () => {
    const empty = fixtureNoDataRange();
    renderPage(`/admin/reports?from=${empty.from}&to=${empty.to}`);

    expect(await screen.findAllByText('No data')).not.toHaveLength(0);
    expect(screen.queryByText(/0\s*₫/)).not.toBeInTheDocument();
    expect((await screen.findAllByText('No screenings in this period')).length).toBe(3);
  });

  it('shows real zeros, not "No data", on a zero-sales day', async () => {
    const zero = fixtureZeroRange();
    renderPage(`/admin/reports?from=${zero.from}&to=${zero.to}`);

    expect((await screen.findAllByText(/0\s*₫/)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('0%')).length).toBeGreaterThan(0);
    expect(screen.queryByText('No data')).not.toBeInTheDocument();
    expect(screen.queryByText('No screenings in this period')).not.toBeInTheDocument();
  });

  it('rejects an invalid range inline, hides KPI skeletons, and does not query', async () => {
    renderPage('/admin/reports?from=2026-12-20&to=2026-12-01');
    expect(
      await screen.findByText('The end date must not be before the start date.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Invalid date range')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Revenue by day' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(reportSpy).not.toHaveBeenCalled();
  });

  it('locks a manager to their cinema and passes it to the query', async () => {
    useSessionMock.mockReturnValue({ user: manager, status: 'authenticated' });
    renderPage(`/admin/reports?cinemaId=${FIXTURE_CINEMAS[1].id}`);

    expect(screen.getByRole('combobox', { name: 'Cinema' })).toBeDisabled();
    await waitFor(() => expect(lastReportQuery().cinemaId).toBe(MANAGER_CINEMA.id));
  });

  it('shows the no-cinema state for a manager without an assigned cinema', async () => {
    useSessionMock.mockReturnValue({
      user: { ...manager, cinemaId: null },
      status: 'authenticated',
    });
    renderPage();
    expect(await screen.findByText('No cinema assigned')).toBeInTheDocument();
    expect(reportSpy).not.toHaveBeenCalled();
  });

  it('shows an error state and retries', async () => {
    reportSpy.mockRejectedValueOnce(new Error('fixture down'));
    renderPage();
    expect(await screen.findByText('Could not load the report')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(reportSpy).toHaveBeenCalledTimes(2));
  });

  it('keeps the movie filter in the URL', async () => {
    renderPage();
    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Movie' }), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'Stellar Odyssey' }));
    await waitFor(() =>
      expect(lastReportQuery().movieId).toBe('aa000000-0000-4000-8000-000000000001'),
    );
  });

  it('shows the real cinema name for a manager with a cinema outside FIXTURE_CINEMAS', async () => {
    const realCinema = {
      id: 'f1111111-1111-4111-8111-111111111111',
      name: 'Rap Demo Real',
      slug: 'rap-demo-real',
      status: 'active',
    };
    vi.stubGlobal(
      'fetch',
      stubFetch({
        'GET /api/v1/admin/cinemas': () => page([realCinema]),
        'GET /api/v1/admin/movies': () => moviesPayload(),
      }),
    );
    useSessionMock.mockReturnValue({
      user: { ...managerUser, cinemaId: realCinema.id },
      status: 'authenticated',
    });

    renderPage('/admin/reports');
    const cinemaSelect = await screen.findByRole('combobox', { name: 'Cinema' });
    expect(cinemaSelect).toBeDisabled();
    await waitFor(() => expect(cinemaSelect).toHaveTextContent(realCinema.name));
    await waitFor(() => expect(lastReportQuery().cinemaId).toBe(realCinema.id));
  });

  it('disables Refresh when a manager has no cinema assigned and never queries reports', async () => {
    useSessionMock.mockReturnValue({
      user: { ...manager, cinemaId: null },
      status: 'authenticated',
    });
    renderPage();
    expect(await screen.findByText('No cinema assigned')).toBeInTheDocument();
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    expect(refresh).toBeDisabled();
    fireEvent.click(refresh);
    expect(reportSpy).not.toHaveBeenCalled();
  });

  it('filters strictly by a real movie ID and returns null summary for unknown refs', async () => {
    const realMovie = { id: 'b1111111-1111-4111-8111-111111111111', title: 'Real Movie A' };
    const otherMovie = { id: 'b2222222-2222-4222-8222-222222222222', title: 'Real Movie B' };
    const filtered = await getReport(
      { ...range(), movieId: realMovie.id },
      { movies: [realMovie, otherMovie] },
    );
    expect(filtered.byMovie.map((m) => m.movieId)).toEqual([realMovie.id]);

    const unknown = await getReport(
      { ...range(), cinemaId: '99999999-9999-4999-8999-999999999999' },
      { cinemas: [{ id: 'f1111111-1111-4111-8111-111111111111', name: 'Real Cinema' }] },
    );
    expect(unknown.summary).toBeNull();
    expect(unknown.byDay).toEqual([]);
    expect(unknown.byMovie).toEqual([]);
  });
});
