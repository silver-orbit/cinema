import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
  '/api/v1/admin/showtimes': () => page([published, cancelled]),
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

    const listCall = calls.find((c) => c.url.startsWith('/api/v1/admin/showtimes'));
    expect(listCall?.url).toContain(`cinemaId=${CINEMA_ID}`);
    expect(listCall?.url).toContain('from=2026-12-20');
    expect(listCall?.url).toContain('to=2026-12-20');
  });

  it('ignores a cinemaId param for cinema-scoped staff', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimesMap()));
    renderPage(`/staff/showtimes?date=2026-12-20&cinemaId=${OTHER_CINEMA_ID}`);

    await screen.findByText('Stellar Odyssey');
    const listCall = calls.find((c) => c.url.startsWith('/api/v1/admin/showtimes'));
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
      calls.find((c) => c.url.startsWith('/api/v1/admin/showtimes') && c.url.includes('from')),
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

  it('keeps the showtimes page in the URL, passes showtimesPage to attendance, and resets on date change', async () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      makeSchedule({
        id: `99999999-9999-4999-8999-${String(i + 1).padStart(12, '0')}`,
        status: 'published',
        startAt: `2026-12-20T${String(8 + i).padStart(2, '0')}:00:00.000Z`,
        movie: {
          id: `m-${i + 1}`,
          title: `Movie ${i + 1}`,
          slug: `movie-${i + 1}`,
          posterUrl: null,
        },
      }),
    );
    vi.stubGlobal(
      'fetch',
      stubFetch(showtimesMap({ '/api/v1/admin/showtimes': () => page(many) })),
    );

    const router = renderPage('/staff/showtimes?date=2026-12-20&page=2');
    expect(await screen.findByText('Movie 11')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Attendance for Movie 11/ });
    expect(link).toHaveAttribute(
      'href',
      '/staff/showtimes/99999999-9999-4999-8999-000000000011/attendance?showtimesPage=2',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(router.state.location.search).not.toContain('page='));
    expect(await screen.findByText('Movie 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(router.state.location.search).toContain('page=2'));

    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-21' } });
    await waitFor(() => {
      const params = new URLSearchParams(router.state.location.search);
      expect(params.get('date')).toBe('2026-12-21');
      expect(params.get('page')).toBeNull();
    });
  });
});
