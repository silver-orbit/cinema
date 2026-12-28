import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AttendancePageResponse, AttendeeDto } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { ATTENDANCE_PAGE_SIZE } from '@/features/staff/attendance/attendance.queries';
import { AttendancePage } from '@/features/staff/attendance/attendance-page';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  jsonResponse,
  makeSchedule,
  SHOWTIME_ID,
  staffUser,
} from '../showtimes-admin/showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

const SECOND_ID = '66666666-6666-4666-8666-666666666666';
const FOREIGN_ID = '77777777-7777-4777-8777-777777777777';
const FOREIGN_CINEMA_ID = '88888888-8888-4888-8888-888888888888';
const EMPTY_ID = '99999999-9999-4999-8999-999999999999';

const published = makeSchedule({ status: 'published', publishedAt: '2026-12-01T00:00:00Z' });
const cancelled = makeSchedule({ status: 'cancelled' });
const second = makeSchedule({ id: SECOND_ID });
const foreign = makeSchedule({ id: FOREIGN_ID, cinemaId: FOREIGN_CINEMA_ID });
const emptyShowtime = makeSchedule({ id: EMPTY_ID });

function makeAttendees(prefix: string, count: number): AttendeeDto[] {
  return Array.from({ length: count }, (_, idx) => {
    const checkedIn = idx % 2 === 0;
    return {
      ticketId: `${prefix}-ticket-${idx + 1}`,
      seatLabel: idx === 0 ? 'A1' : idx === 1 ? 'D5' : `B${idx + 1}`,
      seatTypeCode: idx === 1 ? 'COUPLE' : idx % 5 === 0 ? 'VIP' : 'STANDARD',
      customerName: idx === 0 ? 'Nguyễn Ân' : `Guest ${prefix} ${idx + 1}`,
      bookingCodeSuffix: String(1000 + idx).slice(-4),
      status: checkedIn ? 'checked_in' : 'not_checked_in',
      checkedInAt: checkedIn ? '2026-12-01T12:30:00.000Z' : null,
    };
  });
}

const SHOWTIME_ONE_ROWS = makeAttendees('s1', 25);
const SHOWTIME_TWO_ROWS = makeAttendees('s2', 6);
const FOREIGN_ROWS = makeAttendees('fg', 4);

function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function buildAttendancePage(
  allRows: AttendeeDto[],
  params: URLSearchParams,
): AttendancePageResponse {
  const status = params.get('status');
  const q = params.get('q');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const limit = Math.max(1, Number(params.get('limit')) || ATTENDANCE_PAGE_SIZE);

  const filtered = allRows.filter((row) => {
    if (status && row.status !== status) return false;
    if (q) {
      const needle = foldText(q);
      if (!foldText(row.customerName).includes(needle) && !foldText(row.seatLabel).includes(needle))
        return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const checkedIn = allRows.filter((r) => r.status === 'checked_in').length;

  return {
    success: true,
    data: filtered.slice(start, start + limit),
    summary: {
      totalTickets: allRows.length,
      checkedIn,
      notCheckedIn: allRows.length - checkedIn,
    },
    meta: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
    message: 'OK',
    timestamp: '2026-12-01T12:00:00.000Z',
  };
}

type FetchHandler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function createFetchStub(overrides: Record<string, FetchHandler> = {}) {
  const showtimes: Record<string, ReturnType<typeof makeSchedule>> = {
    [SHOWTIME_ID]: published,
    [SECOND_ID]: second,
    [FOREIGN_ID]: foreign,
    [EMPTY_ID]: emptyShowtime,
  };
  const attendanceByShowtime: Record<string, AttendeeDto[]> = {
    [SHOWTIME_ID]: SHOWTIME_ONE_ROWS,
    [SECOND_ID]: SHOWTIME_TWO_ROWS,
    [FOREIGN_ID]: FOREIGN_ROWS,
    [EMPTY_ID]: [],
  };

  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const raw =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(raw, 'http://localhost');
    const override = overrides[url.pathname];
    if (override) return override(url, init);

    const attendanceMatch = url.pathname.match(
      /^\/api\/v1\/admin\/showtimes\/([^/]+)\/attendance$/,
    );
    if (attendanceMatch) {
      // Backend rejects empty q parameter with 400.
      if (url.searchParams.has('q') && url.searchParams.get('q') === '') {
        return jsonResponse(
          { success: false, code: 'VALIDATION_ERROR', message: 'Invalid q' },
          400,
        );
      }
      const rows = attendanceByShowtime[attendanceMatch[1]];
      if (!rows) {
        return jsonResponse(
          { success: false, code: 'SHOWTIME.NOT_FOUND', message: 'Not found' },
          404,
        );
      }
      return jsonResponse(buildAttendancePage(rows, url.searchParams));
    }

    const showtimeMatch = url.pathname.match(/^\/api\/v1\/admin\/showtimes\/([^/]+)$/);
    if (showtimeMatch) {
      const item = showtimes[showtimeMatch[1]];
      if (item) return jsonResponse({ success: true, data: item });
      return jsonResponse(
        { success: false, code: 'SHOWTIME.NOT_FOUND', message: 'Not found' },
        404,
      );
    }

    return jsonResponse({ success: false, code: 'NOT_FOUND', message: 'Not found' }, 404);
  });
}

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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AttendancePage', () => {
  it('renders the screening header, seatTypeCode badges, and paginated rows without PII', async () => {
    const fetchSpy = createFetchStub();
    vi.stubGlobal('fetch', fetchSpy);
    renderAttendance(pathFor(SHOWTIME_ID));

    expect(await screen.findByText(/Stellar Odyssey — Room 1/)).toBeInTheDocument();
    expect(await screen.findByText('A1')).toBeInTheDocument();
    expect(screen.getByText('COUPLE')).toBeInTheDocument();
    expect(screen.getAllByText(/•••• \d{4}/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();

    // Never send an empty `q` query parameter when the search box is blank.
    const attendanceCall = fetchSpy.mock.calls.find(([u]) => String(u).includes('/attendance'));
    expect(attendanceCall).toBeDefined();
    expect(new URL(String(attendanceCall![0]), 'http://localhost').searchParams.has('q')).toBe(
      false,
    );
  });

  it('keeps whole-showtime totals unchanged when paging and filtering', async () => {
    vi.stubGlobal('fetch', createFetchStub());
    renderAttendance(pathFor(SHOWTIME_ID));

    await screen.findByText('A1');
    expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(
      String(SHOWTIME_ONE_ROWS.length),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findByText(SHOWTIME_ONE_ROWS[ATTENDANCE_PAGE_SIZE].seatLabel);
    expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(
      String(SHOWTIME_ONE_ROWS.length),
    );
  });

  it('filters by status and resets to page 1', async () => {
    vi.stubGlobal('fetch', createFetchStub());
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

  it('sends accent-insensitive q in the API request without putting it in the URL and omits q when cleared', async () => {
    const fetchSpy = createFetchStub();
    vi.stubGlobal('fetch', fetchSpy);
    const { router } = renderAttendance(`${pathFor(SHOWTIME_ID)}?page=2`);

    const input = await screen.findByRole('searchbox', { name: 'Search seat or guest' });
    fireEvent.change(input, { target: { value: 'nguyen an' } });

    await waitFor(() => {
      const urls = fetchSpy.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes('/attendance'));
      expect(
        urls.some((u) => new URL(u, 'http://localhost').searchParams.get('q') === 'nguyen an'),
      ).toBe(true);
    });
    expect(await screen.findByText('Nguyễn Ân')).toBeInTheDocument();
    expect(router.state.location.search).not.toContain('q=');
    expect(router.state.location.search).not.toContain('nguyen');
    expect(router.state.location.search).not.toContain('page=');

    // Clearing to whitespace must not send `q=` (which BE rejects with 400).
    fireEvent.change(input, { target: { value: '   ' } });
    await waitFor(() => {
      const lastAttendance = fetchSpy.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes('/attendance'))
        .at(-1);
      expect(lastAttendance).toBeDefined();
      expect(new URL(lastAttendance!, 'http://localhost').searchParams.has('q')).toBe(false);
    });
  });

  it('ignores stale responses when switching showtimes while an earlier request is still pending', async () => {
    let resolveFirst!: (res: Response) => void;
    const firstPending = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    let firstIntercepted = false;

    const fetchSpy = createFetchStub({
      [`/api/v1/admin/showtimes/${SHOWTIME_ID}/attendance`]: () => {
        if (!firstIntercepted) {
          firstIntercepted = true;
          return firstPending;
        }
        return jsonResponse(buildAttendancePage(SHOWTIME_ONE_ROWS, new URLSearchParams()));
      },
    });
    vi.stubGlobal('fetch', fetchSpy);

    const { router } = renderAttendance(pathFor(SHOWTIME_ID));
    await waitFor(() => expect(firstIntercepted).toBe(true));

    await act(async () => {
      await router.navigate(pathFor(SECOND_ID));
    });

    await waitFor(() =>
      expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(
        String(SHOWTIME_TWO_ROWS.length),
      ),
    );

    // Resolving the stale first screening request must not overwrite the second screening.
    await act(async () => {
      resolveFirst(
        jsonResponse({
          success: true,
          data: [
            {
              ticketId: 'stale-ticket',
              seatLabel: 'Z9',
              seatTypeCode: 'VIP',
              customerName: 'Stale Guest',
              bookingCodeSuffix: '9999',
              status: 'checked_in',
              checkedInAt: '2026-12-01T10:00:00.000Z',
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
          message: 'OK',
          timestamp: '2026-12-01T12:00:00.000Z',
        }),
      );
    });

    expect(screen.queryByText('Stale Guest')).not.toBeInTheDocument();
    expect(screen.getByText('Total tickets').parentElement).toHaveTextContent(
      String(SHOWTIME_TWO_ROWS.length),
    );
  });

  it('clears the previous screening search state after switching showtime', async () => {
    vi.stubGlobal('fetch', createFetchStub());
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
    const fetchSpy = createFetchStub();
    vi.stubGlobal('fetch', fetchSpy);
    renderAttendance(pathFor(FOREIGN_ID));
    expect(await screen.findByText('Showtime not available')).toBeInTheDocument();
    expect(screen.getByText(/outside your cinema/)).toBeInTheDocument();
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes('/attendance'))).toBe(false);
  });

  it('shows not available when the attendance endpoint itself returns 404 SHOWTIME.NOT_FOUND', async () => {
    vi.stubGlobal(
      'fetch',
      createFetchStub({
        [`/api/v1/admin/showtimes/${SHOWTIME_ID}/attendance`]: () =>
          jsonResponse(
            { success: false, code: 'SHOWTIME.NOT_FOUND', message: 'Showtime not found' },
            404,
          ),
      }),
    );
    renderAttendance(pathFor(SHOWTIME_ID));
    expect(await screen.findByText('Showtime not available')).toBeInTheDocument();
  });

  it('lets an admin open a showtime from any cinema', async () => {
    vi.stubGlobal('fetch', createFetchStub());
    renderAttendance(pathFor(FOREIGN_ID), adminUser);
    expect(await screen.findByText(/Stellar Odyssey — Room 1/)).toBeInTheDocument();
    expect(await screen.findByText('A1')).toBeInTheDocument();
  });

  it('distinguishes no tickets sold from no filter matches', async () => {
    vi.stubGlobal('fetch', createFetchStub());
    const { unmount } = renderAttendance(pathFor(EMPTY_ID));
    expect(await screen.findByText('No tickets sold for this screening.')).toBeInTheDocument();
    unmount();

    renderAttendance(pathFor(SHOWTIME_ID));
    const input = await screen.findByRole('searchbox', { name: 'Search seat or guest' });
    fireEvent.change(input, { target: { value: 'no-such-seat-zzz' } });
    expect(await screen.findByText('No tickets match the current filters.')).toBeInTheDocument();
  });

  it('shows an error state and retries', async () => {
    let failedOnce = false;
    vi.stubGlobal(
      'fetch',
      createFetchStub({
        [`/api/v1/admin/showtimes/${SHOWTIME_ID}/attendance`]: (url) => {
          if (!failedOnce) {
            failedOnce = true;
            return jsonResponse({ success: false, code: 'INTERNAL_ERROR', message: 'boom' }, 500);
          }
          return jsonResponse(buildAttendancePage(SHOWTIME_ONE_ROWS, url.searchParams));
        },
      }),
    );
    renderAttendance(pathFor(SHOWTIME_ID));

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('A1')).toBeInTheDocument();
  });

  it('warns that a cancelled screening is read-only', async () => {
    vi.stubGlobal(
      'fetch',
      createFetchStub({
        [`/api/v1/admin/showtimes/${SHOWTIME_ID}`]: () =>
          jsonResponse({ success: true, data: cancelled }),
      }),
    );
    renderAttendance(pathFor(SHOWTIME_ID));
    expect(await screen.findByText('This screening was cancelled')).toBeInTheDocument();
  });
});
