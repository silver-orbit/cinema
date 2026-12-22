import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSession, type SessionUser } from '@/features/auth/session';
import {
  ATTENDANCE_PAGE_SIZE,
  attendanceTickets,
  EMPTY_SHOWTIME_PREFIX,
  fetchShowtimeAttendance,
} from '@/features/staff/attendance/attendance.fixture';
import { AttendancePage } from '@/features/staff/attendance/attendance-page';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  jsonResponse,
  makeSchedule,
  SHOWTIME_ID,
  staffUser,
  stubFetch,
  type FetchMap,
} from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('@/features/staff/attendance/attendance.fixture', async (importOriginal) => {
  const mod =
    await importOriginal<typeof import('@/features/staff/attendance/attendance.fixture')>();
  return { ...mod, fetchShowtimeAttendance: vi.fn(mod.fetchShowtimeAttendance) };
});

const useSessionMock = vi.mocked(useSession);
const fetchMock = vi.mocked(fetchShowtimeAttendance);

const SECOND_ID = '66666666-6666-4666-8666-666666666666';
const FOREIGN_ID = '77777777-7777-4777-8777-777777777777';
const FOREIGN_CINEMA_ID = '88888888-8888-4888-8888-888888888888';

const published = makeSchedule({ status: 'published', publishedAt: '2026-12-01T00:00:00Z' });
const cancelled = makeSchedule({ status: 'cancelled' });
const second = makeSchedule({ id: SECOND_ID });
const foreign = makeSchedule({ id: FOREIGN_ID, cinemaId: FOREIGN_CINEMA_ID });

const showtimeMap = (overrides: FetchMap = {}): FetchMap => ({
  [`/api/v1/admin/showtimes/${SHOWTIME_ID}`]: () =>
    jsonResponse({ success: true, data: published }),
  [`/api/v1/admin/showtimes/${SECOND_ID}`]: () => jsonResponse({ success: true, data: second }),
  [`/api/v1/admin/showtimes/${FOREIGN_ID}`]: () => jsonResponse({ success: true, data: foreign }),
  ...overrides,
});

const pathFor = (id: string) => `/staff/showtimes/${id}/attendance`;

function renderAttendance(url: string, user: SessionUser = staffUser) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const router = createMemoryRouter(
    [{ path: '/staff/showtimes/:id/attendance', element: <AttendancePage /> }],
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
  fetchMock.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AttendancePage', () => {
  it('renders the screening header and paginated rows without PII', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    renderAttendance(pathFor(SHOWTIME_ID));

    expect(await screen.findByText(/Stellar Odyssey — Hall 1/)).toBeInTheDocument();
    const tickets = attendanceTickets(SHOWTIME_ID);
    expect(await screen.findByText(tickets[0].seatLabel)).toBeInTheDocument();
    expect(screen.getAllByText(/•••• \d{4}/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
  });

  it('keeps whole-showtime totals when paging to page 2', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    renderAttendance(pathFor(SHOWTIME_ID));

    const total = attendanceTickets(SHOWTIME_ID).length;
    await screen.findByText(attendanceTickets(SHOWTIME_ID)[0].seatLabel);
    expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(String(total));

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    const page2 = attendanceTickets(SHOWTIME_ID).slice(ATTENDANCE_PAGE_SIZE);
    await screen.findByText(page2[0].seatLabel);
    expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(String(total));
  });

  it('filters by status and resets to page 1', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    const router = renderAttendance(`${pathFor(SHOWTIME_ID)}?page=2`);

    await screen.findByText('Total tickets');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Status filter' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Checked in' }));

    await waitFor(() => expect(router.state.location.search).toContain('status=checked_in'));
    expect(router.state.location.search).not.toContain('page=');
    await waitFor(() => {
      const badges = screen.getAllByText('Checked in', { selector: 'td span' });
      expect(badges.length).toBeGreaterThan(0);
      expect(screen.queryByText('Not checked in', { selector: 'td span' })).toBeNull();
    });
  });

  it('does not show the previous screening after switching showtime', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    const router = renderAttendance(pathFor(SHOWTIME_ID));

    // Pick a booking suffix unique to the first screening so stale rows are detectable.
    const secondSuffixes = new Set(attendanceTickets(SECOND_ID).map((t) => t.bookingCodeSuffix));
    const first = attendanceTickets(SHOWTIME_ID).find(
      (t) => t.pairLabel === null && !secondSuffixes.has(t.bookingCodeSuffix),
    )!;
    await screen.findByText(`•••• ${first.bookingCodeSuffix}`);

    await act(async () => {
      await router.navigate(pathFor(SECOND_ID));
    });
    await waitFor(() =>
      expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(
        String(attendanceTickets(SECOND_ID).length),
      ),
    );
    expect(screen.queryByText(`•••• ${first.bookingCodeSuffix}`)).not.toBeInTheDocument();
    const lastFetch = fetchMock.mock.calls.at(-1);
    expect(lastFetch?.[0]).toBe(SECOND_ID);
  });

  it('clears the previous screening search after switching showtime', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    const router = renderAttendance(`${pathFor(SHOWTIME_ID)}?q=H7`);

    const input = await screen.findByLabelText('Search seat or guest');
    expect(input).toHaveValue('H7');

    await act(async () => {
      await router.navigate(pathFor(SECOND_ID));
    });
    expect(screen.getByLabelText('Search seat or guest')).toHaveValue('');
    // Past the debounce window the stale q must not leak into B's URL.
    await waitFor(() => expect(router.state.location.search).not.toContain('q='), {
      timeout: 1000,
    });
  });

  it('shows skeletons in the stats while the summary is loading', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    renderAttendance(pathFor(SHOWTIME_ID));

    const card = screen.getByText('Total tickets').parentElement!;
    expect(card).toHaveAttribute('aria-busy', 'true');
    expect(card.querySelectorAll('[data-slot="skeleton"], .animate-pulse').length).toBeGreaterThan(
      0,
    );
    expect(card).not.toHaveTextContent('0');

    await screen.findByText(attendanceTickets(SHOWTIME_ID)[0].seatLabel);
    expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(
      String(attendanceTickets(SHOWTIME_ID).length),
    );
  });

  it('warns that a cancelled screening is read-only', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        showtimeMap({
          [`/api/v1/admin/showtimes/${SHOWTIME_ID}`]: () =>
            jsonResponse({ success: true, data: cancelled }),
        }),
      ),
    );
    renderAttendance(pathFor(SHOWTIME_ID));
    expect(await screen.findByText('This screening was cancelled')).toBeInTheDocument();
  });

  it('blocks a showtime outside the staff cinema without fetching its list', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    renderAttendance(pathFor(FOREIGN_ID));
    expect(await screen.findByText('Showtime not available')).toBeInTheDocument();
    expect(screen.getByText(/outside your cinema/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets an admin open a showtime from any cinema', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    renderAttendance(pathFor(FOREIGN_ID), adminUser);
    expect(await screen.findByText(/Stellar Odyssey — Hall 1/)).toBeInTheDocument();
  });

  it('distinguishes no tickets sold from no filter matches', async () => {
    const emptyId = `${EMPTY_SHOWTIME_PREFIX}-0000-4000-8000-000000000000`;
    vi.stubGlobal(
      'fetch',
      stubFetch(
        showtimeMap({
          [`/api/v1/admin/showtimes/${emptyId}`]: () =>
            jsonResponse({ success: true, data: makeSchedule({ id: emptyId }) }),
        }),
      ),
    );
    useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
    const router = createMemoryRouter(
      [{ path: '/staff/showtimes/:id/attendance', element: <AttendancePage /> }],
      { initialEntries: [pathFor(emptyId)] },
    );
    const { unmount } = render(
      <QueryClientProvider client={createTestQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('No tickets sold for this screening.')).toBeInTheDocument();
    unmount();

    renderAttendance(`${pathFor(SHOWTIME_ID)}?q=no-such-seat-zzz`);
    expect(await screen.findByText('No tickets match the current filters.')).toBeInTheDocument();
  });

  it('shows an error state and retries', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    fetchMock.mockRejectedValueOnce(new Error('boom'));
    renderAttendance(pathFor(SHOWTIME_ID));

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    const tickets = attendanceTickets(SHOWTIME_ID);
    expect(await screen.findByText(tickets[0].seatLabel)).toBeInTheDocument();
  });

  it('disables Refresh while the showtime scope is still loading', async () => {
    let resolveShowtime!: (response: Response) => void;
    const pendingShowtime = new Promise<Response>((resolve) => {
      resolveShowtime = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith(`/api/v1/admin/showtimes/${SHOWTIME_ID}`)) return pendingShowtime;
        return Promise.resolve(jsonResponse({ success: false, code: 'NOT_FOUND' }, 404));
      }),
    );

    renderAttendance(pathFor(SHOWTIME_ID));

    const refreshButton = screen.getByRole('button', { name: 'Refresh' });
    expect(refreshButton).toBeDisabled();
    fireEvent.click(refreshButton);
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      resolveShowtime(jsonResponse({ success: true, data: published }));
    });
    await waitFor(() => expect(refreshButton).not.toBeDisabled());
    expect(fetchMock).toHaveBeenCalled();
  });

  it('preserves status changes made within the search debounce window', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    const router = renderAttendance(pathFor(SHOWTIME_ID));

    const input = await screen.findByLabelText('Search seat or guest');
    fireEvent.change(input, { target: { value: 'H7' } });

    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Status filter' }), {
      key: 'ArrowDown',
    });
    fireEvent.click(await screen.findByRole('option', { name: 'Checked in' }));

    await waitFor(() => expect(router.state.location.search).toContain('status=checked_in'));
    await waitFor(
      () => {
        const params = new URLSearchParams(router.state.location.search);
        expect(params.get('q')).toBe('H7');
        expect(params.get('status')).toBe('checked_in');
      },
      { timeout: 1000 },
    );
  });

  it('distinguishes showtime 404 from transient server errors and allows retry', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        showtimeMap({
          [`/api/v1/admin/showtimes/${SHOWTIME_ID}`]: () =>
            jsonResponse({ success: false, code: 'SHOWTIME.NOT_FOUND', message: 'Missing' }, 404),
        }),
      ),
    );
    const { unmount } = (() => {
      useSessionMock.mockReturnValue({ user: staffUser, status: 'authenticated' });
      const router = createMemoryRouter(
        [{ path: '/staff/showtimes/:id/attendance', element: <AttendancePage /> }],
        { initialEntries: [pathFor(SHOWTIME_ID)] },
      );
      return render(
        <QueryClientProvider client={createTestQueryClient()}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      );
    })();
    expect(await screen.findByText('Showtime not available')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
    unmount();

    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      stubFetch(
        showtimeMap({
          [`/api/v1/admin/showtimes/${SHOWTIME_ID}`]: () => {
            attempts += 1;
            if (attempts === 1) {
              return jsonResponse(
                { success: false, code: 'INTERNAL', message: 'Server error' },
                500,
              );
            }
            return jsonResponse({ success: true, data: published });
          },
        }),
      ),
    );
    renderAttendance(pathFor(SHOWTIME_ID));

    expect(await screen.findByText('Could not load showtime')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Stellar Odyssey — Hall 1/)).toBeInTheDocument();
  });

  it('preserves showtimesPage separately from attendance page in the back link', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    renderAttendance(`${pathFor(SHOWTIME_ID)}?showtimesPage=2&page=3`);

    const backLink = await screen.findByRole('link', { name: 'Attendance' });
    await waitFor(() =>
      expect(backLink).toHaveAttribute(
        'href',
        `/staff/showtimes?date=${published.showDate}&page=2`,
      ),
    );
  });
});
