import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { FIXTURE_CINEMAS } from '@/features/orders-admin/orders.fixture';
import {
  fixtureNoDataRange,
  fixtureNoPreviousRange,
  fixtureZeroRange,
  getOverviewReport,
  REPORT_MOVIES,
  type ReportFilterQuery,
  type ReportFixtureOptions,
} from '@/features/reports/reports.fixture';
import { ReportsPage } from '@/features/reports/reports-page';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { formatCurrency } from '@/lib/format';
import { renderWithProviders } from '../../render';
import { adminUser, managerUser, page, stubFetch } from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const overviewSpy = vi.hoisted(() =>
  vi.fn<(q: ReportFilterQuery, opts?: ReportFixtureOptions) => unknown>(),
);

vi.mock('@/features/reports/reports.fixture', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/reports/reports.fixture')>();
  overviewSpy.mockImplementation(actual.getOverviewReport);
  return {
    ...actual,
    getOverviewReport: (q: ReportFilterQuery, opts?: ReportFixtureOptions) => overviewSpy(q, opts),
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
  page(
    REPORT_MOVIES.map((m) => ({
      id: m.id,
      title: m.title,
      posterUrl: m.posterUrl,
    })),
  );

function renderPage(path = '/admin/reports') {
  return renderWithProviders(<ReportsPage />, { path });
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

describe('ReportsPage (Overview #223)', () => {
  it('renders KPIs, daily charts, screen-reader tables, and by-day table for admin', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Reports' })).toBeInTheDocument();

    const expected = await getOverviewReport(range());
    expect(expected.summary).not.toBeNull();
    const vnd = new RegExp(
      expected.summary!.revenue.toLocaleString('vi-VN').replaceAll('.', '\\.') + '\\s*₫',
    );
    expect((await screen.findAllByText(vnd)).length).toBeGreaterThan(0);

    expect(screen.getByRole('img', { name: /Revenue over 7 days/ })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Revenue data' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Tickets sold data' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Occupancy data' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Revenue by day' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Cinema' })).toBeInTheDocument();
  });

  it('hides the cinema filter for a manager and scopes overview to their cinema', async () => {
    useSessionMock.mockReturnValue({ user: manager, status: 'authenticated' });
    renderPage(`/admin/reports?cinemaId=${FIXTURE_CINEMAS[1].id}`);

    expect(await screen.findByRole('table', { name: 'Revenue by day' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Cinema' })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(overviewSpy.mock.calls.at(-1)?.[0].cinemaId).toBe(MANAGER_CINEMA.id),
    );
  });

  it('shows the no-cinema state for a manager without an assigned cinema', async () => {
    useSessionMock.mockReturnValue({
      user: { ...manager, cinemaId: null },
      status: 'authenticated',
    });
    renderPage();
    expect(await screen.findByText('No cinema assigned')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(overviewSpy).not.toHaveBeenCalled();
  });

  it('marks dates without screenings as null gaps rather than 0', async () => {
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
  });

  it('handles null previous.summary cleanly by showing "No prior period data"', async () => {
    const noPrev = fixtureNoPreviousRange();
    renderPage(`/admin/reports?from=${noPrev.from}&to=${noPrev.to}`);

    expect((await screen.findAllByText(/No prior period data/)).length).toBeGreaterThan(0);
  });

  it('blocks date ranges over 31 days and reversed dates before calling overview API', async () => {
    const { unmount } = renderPage('/admin/reports?from=2026-11-01&to=2026-12-05');
    expect(await screen.findByText('Date range is limited to 31 days.')).toBeInTheDocument();
    expect(screen.getByText('Invalid date range')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(overviewSpy).not.toHaveBeenCalled();

    unmount();

    renderPage('/admin/reports?from=2026-12-20&to=2026-12-01');
    expect(
      await screen.findByText('The end date must not be before the start date.'),
    ).toBeInTheDocument();
    expect(overviewSpy).not.toHaveBeenCalled();
  });

  it('updates charts and totals when the movie filter changes', async () => {
    renderPage();
    await screen.findByRole('table', { name: 'Revenue data' });
    const expected = await getOverviewReport({ ...range(), movieId: REPORT_MOVIES[0].id });

    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Movie' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Stellar Odyssey' }));
    await waitFor(() =>
      expect(overviewSpy.mock.calls.at(-1)?.[0].movieId).toBe(REPORT_MOVIES[0].id),
    );

    const fmtVnd = (v: number | null) => (v === null ? 'No screenings' : formatCurrency(v));
    await waitFor(() => {
      const rows = screen.getByRole('table', { name: 'Revenue data' }).querySelectorAll('tbody tr');
      expected.byDay.forEach((d, i) => {
        expect(rows[i].textContent).toContain(fmtVnd(d.revenue));
      });
    });
  });

  it('shows an error banner and retries when overview fails', async () => {
    overviewSpy.mockRejectedValueOnce(new Error('overview down'));
    renderPage();
    expect(await screen.findByText('Could not load the overview report')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('table', { name: 'Revenue by day' })).toBeInTheDocument();
  });
});
