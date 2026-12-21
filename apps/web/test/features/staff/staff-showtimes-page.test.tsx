import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import { StaffShowtimesPage } from '@/features/staff/staff-showtimes-page';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  calls,
  cinemaAdmin,
  CINEMA_ID,
  makeSchedule,
  page,
  SHOWTIME_ID,
  staffUser,
  stubFetch,
  type FetchMap,
} from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const OTHER_SHOWTIME_ID = '44444444-4444-4444-8444-444444444444';
const OTHER_CINEMA_ID = '55555555-5555-4555-8555-555555555555';

const published = makeSchedule({ status: 'published' });
const cancelled = makeSchedule({
  id: OTHER_SHOWTIME_ID,
  status: 'cancelled',
  cancelledAt: '2026-12-20T10:00:00Z',
  movie: { id: 'm2', title: 'Silent Comet', slug: 'silent-comet', posterUrl: null },
});

const showtimesMap = (overrides: FetchMap = {}): FetchMap => ({
  '/api/v1/cinemas': () => page([cinemaAdmin]),
  '/api/v1/showtimes': () => page([published, cancelled]),
  ...overrides,
});

function renderPage(url = '/staff/showtimes?date=2026-12-20', user: SessionUser = staffUser) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const router = createMemoryRouter(
    [{ path: '/staff/showtimes', element: <StaffShowtimesPage /> }],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

afterEach(() => {
  calls.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('StaffShowtimesPage', () => {
  it('lists published and cancelled showtimes for the staff cinema, marking cancelled rows', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimesMap()));
    renderPage();

    expect(await screen.findByText('Stellar Odyssey')).toBeInTheDocument();
    expect(screen.getByText('Silent Comet')).toBeInTheDocument();
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0);

    const listCall = calls.find((c) => c.url.startsWith('/api/v1/showtimes'));
    expect(listCall?.url).toContain(`cinemaId=${CINEMA_ID}`);
    expect(listCall?.url).toContain('from=2026-12-20');
    expect(listCall?.url).toContain('to=2026-12-20');
  });

  it('ignores a cinemaId param for cinema-scoped staff', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimesMap()));
    renderPage(`/staff/showtimes?date=2026-12-20&cinemaId=${OTHER_CINEMA_ID}`);

    await screen.findByText('Stellar Odyssey');
    const listCall = calls.find((c) => c.url.startsWith('/api/v1/showtimes'));
    expect(listCall?.url).toContain(`cinemaId=${CINEMA_ID}`);
  });

  it('links rows to attendance without a cinemaId for staff', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimesMap()));
    renderPage();

    const link = await screen.findByRole('link', { name: /Attendance for Stellar Odyssey/ });
    expect(link).toHaveAttribute('href', `/staff/showtimes/${SHOWTIME_ID}/attendance`);
  });

  it('prompts an admin to choose a cinema and scopes the list when chosen', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimesMap()));
    const router = renderPage('/staff/showtimes?date=2026-12-20', adminUser);
    expect(screen.getByText(/Select a working cinema/)).toBeInTheDocument();
    expect(
      calls.find((c) => c.url.startsWith('/api/v1/showtimes') && c.url.includes('from')),
    ).toBeUndefined();

    router.navigate(`/staff/showtimes?date=2026-12-20&cinemaId=${OTHER_CINEMA_ID}`);
    await screen.findByText('Stellar Odyssey');
    const link = screen.getAllByRole('link', { name: /Attendance for Stellar Odyssey/ })[0];
    expect(link).toHaveAttribute(
      'href',
      `/staff/showtimes/${SHOWTIME_ID}/attendance?cinemaId=${OTHER_CINEMA_ID}`,
    );
  });

  it('shows a no-cinema state when the account has none assigned', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimesMap()));
    renderPage('/staff/showtimes', { ...staffUser, cinemaId: null });
    expect(await screen.findByText('No cinema assigned')).toBeInTheDocument();
  });
});
