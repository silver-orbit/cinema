import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import {
  fixtureNoDataRange,
  fixtureZeroRange,
  getReport,
  type ReportQuery,
} from '@/features/reports/reports.fixture';
import { ReportsPage } from '@/features/reports/reports-page';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { createTestQueryClient } from '../../render';
import { adminUser, managerUser, page, stubFetch } from '../showtimes-admin/showtimes-admin.mocks';
import { FIXTURE_CINEMAS } from '@/features/orders-admin/orders.fixture';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const reportSpy = vi.hoisted(() => vi.fn<(q: ReportQuery) => unknown>());
vi.mock('@/features/reports/reports.fixture', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/reports/reports.fixture')>();
  reportSpy.mockImplementation(actual.getReport);
  return { ...actual, getReport: (q: ReportQuery) => reportSpy(q) };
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
      'GET /api/v1/cinemas': () => cinemasPayload(),
      'GET /api/v1/movies': () => moviesPayload(),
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
    expect(await screen.findByText(vnd)).toBeInTheDocument();
    expect(
      screen.getByText(
        `${expected.summary!.ordersCancelled} / ${expected.summary!.ordersRefunded}`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Revenue by day' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Revenue by movie' })).toBeInTheDocument();
  });

  it('shows No data on every KPI when the range has no screenings', async () => {
    const empty = fixtureNoDataRange();
    renderPage(`/admin/reports?from=${empty.from}&to=${empty.to}`);

    expect(await screen.findAllByText('No data')).not.toHaveLength(0);
    expect(screen.queryByText(/0\s*₫/)).not.toBeInTheDocument();
  });

  it('shows real zeros and a dash for null occupancy on a zero-sales day', async () => {
    const zero = fixtureZeroRange();
    renderPage(`/admin/reports?from=${zero.from}&to=${zero.to}`);

    expect((await screen.findAllByText(/0\s*₫/)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('—')).length).toBeGreaterThan(0);
    expect(screen.queryByText('No data')).not.toBeInTheDocument();
  });

  it('rejects an invalid range inline and does not query', async () => {
    renderPage('/admin/reports?from=2026-12-20&to=2026-12-01');
    expect(
      await screen.findByText('The end date must not be before the start date.'),
    ).toBeInTheDocument();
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
});
