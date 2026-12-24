import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { useSession, type SessionUser } from '@/features/auth/session';
import {
  ATTENDANCE_PAGE_SIZE,
  attendanceTickets,
  EMPTY_SHOWTIME_PREFIX,
  fetchShowtimeAttendance,
  type AttendanceResponse,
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
  const result = render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, ...result };
}

afterEach(() => {
  fetchMock.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AttendancePage', () => {
  it('renders the screening header, seatTypeCode badges, and paginated rows without PII', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    renderAttendance(pathFor(SHOWTIME_ID));

    expect(await screen.findByText(/Stellar Odyssey — Hall 1/)).toBeInTheDocument();
    const tickets = attendanceTickets(SHOWTIME_ID);
    expect(await screen.findByText(tickets[0].seatLabel)).toBeInTheDocument();
    expect(screen.getByText('COUPLE')).toBeInTheDocument();
    expect(screen.getAllByText(/•••• [A-Z0-9]{4}/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
  });

  it('keeps whole-showtime totals unchanged when paging and filtering', async () => {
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
    const { router } = renderAttendance(`${pathFor(SHOWTIME_ID)}?page=2`);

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

  it('keeps the guest/seat search keyword in component state and never puts it in the URL', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    const { router } = renderAttendance(`${pathFor(SHOWTIME_ID)}?page=2`);

    const input = await screen.findByRole('searchbox', { name: 'Search seat or guest' });
    fireEvent.change(input, { target: { value: 'An Nguyen' } });

    await waitFor(
      () => {
        expect(fetchMock.mock.calls.at(-1)?.[1]?.q).toBe('An Nguyen');
      },
      { timeout: 1000 },
    );
    expect(router.state.location.search).not.toContain('q=');
    expect(router.state.location.search).not.toContain('An');
    expect(router.state.location.search).not.toContain('page=');
  });

  it('ignores stale responses when switching showtimes while an earlier request is still pending', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    let resolveFirst!: (res: AttendanceResponse) => void;
    const firstPending = new Promise<AttendanceResponse>((resolve) => {
      resolveFirst = resolve;
    });
    const actualImpl = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementationOnce(() => firstPending);

    const { router } = renderAttendance(pathFor(SHOWTIME_ID));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(SHOWTIME_ID, expect.anything(), expect.anything()),
    );

    // Switch showtime before the first screening's attendance finishes loading.
    fetchMock.mockImplementation(actualImpl);
    await act(async () => {
      await router.navigate(pathFor(SECOND_ID));
    });

    await waitFor(() =>
      expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(
        String(attendanceTickets(SECOND_ID).length),
      ),
    );

    // Resolving the stale first screening request must not overwrite the second screening.
    await act(async () => {
      resolveFirst({
        data: [
          {
            ticketId: 'stale-ticket',
            seatLabel: 'Z9',
            seatTypeCode: 'VIP',
            customerName: 'Stale Guest',
            bookingCodeSuffix: '9999',
            status: 'checked_in',
            checkedInAt: '2026-12-01T10:00:00Z',
          },
        ],
        summary: { totalTickets: 999, checkedIn: 999, notCheckedIn: 0 },
        meta: {
          total: 1,
          page: 1,
          limit: ATTENDANCE_PAGE_SIZE,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      });
    });

    expect(screen.queryByText('Stale Guest')).not.toBeInTheDocument();
    expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(
      String(attendanceTickets(SECOND_ID).length),
    );
  });

  it('clears the previous screening search state after switching showtime', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    const { router } = renderAttendance(pathFor(SHOWTIME_ID));

    const input = await screen.findByRole('searchbox', { name: 'Search seat or guest' });
    fireEvent.change(input, { target: { value: 'A1' } });
    expect(input).toHaveValue('A1');

    await act(async () => {
      await router.navigate(pathFor(SECOND_ID));
    });
    expect(screen.getByRole('searchbox', { name: 'Search seat or guest' })).toHaveValue('');
  });

  it('blocks a showtime outside the staff cinema without fetching its list', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    renderAttendance(pathFor(FOREIGN_ID));
    expect(await screen.findByText('Showtime not available')).toBeInTheDocument();
    expect(screen.getByText(/outside your cinema/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows not available when the attendance endpoint itself returns 404', async () => {
    vi.stubGlobal('fetch', stubFetch(showtimeMap()));
    fetchMock.mockRejectedValueOnce(new ApiError(404, 'SHOWTIME.NOT_FOUND', 'Not found'));
    renderAttendance(pathFor(SHOWTIME_ID));
    expect(await screen.findByText('Showtime not available')).toBeInTheDocument();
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
    const { unmount } = renderAttendance(pathFor(emptyId));
    expect(await screen.findByText('No tickets sold for this screening.')).toBeInTheDocument();
    unmount();

    renderAttendance(pathFor(SHOWTIME_ID));
    const input = await screen.findByRole('searchbox', { name: 'Search seat or guest' });
    fireEvent.change(input, { target: { value: 'no-such-seat-zzz' } });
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
});
