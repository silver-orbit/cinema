import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CinemaAdminStatus, RoomStatus, type ShowtimeAdmin } from '@/api/generated/model';
import { usePreviewShowtimePrices } from '@/api/generated/endpoints/showtimes/showtimes';
import { useSession, type SessionUser } from '@/features/auth/session';
import { ShowtimeFormDialog } from '@/features/showtimes-admin/showtime-form-dialog';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  calls,
  CINEMA_ID,
  err,
  jsonResponse,
  page,
  ROOM_ID,
  SHOWTIME_ID,
  stubFetch,
  type FetchMap,
} from './showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const useSessionMock = vi.mocked(useSession);

const ROOM_2 = '55555555-5555-4555-8555-555555555555';
const MOVIE_ID = '66666666-6666-4666-8666-666666666666';
const VERSION_ID = '77777777-7777-4777-8777-777777777777';

const cinema = {
  id: CINEMA_ID,
  name: 'Rap Demo',
  slug: 'rap-demo',
  status: CinemaAdminStatus.active,
};
const cinema2 = {
  id: '88888888-8888-4888-8888-888888888888',
  name: 'Second Cinema',
  slug: 'second',
  status: CinemaAdminStatus.active,
};

const room = {
  id: ROOM_ID,
  cinemaId: CINEMA_ID,
  code: 'H1',
  name: 'Hall 1',
  status: RoomStatus.active,
  experiences: ['STANDARD'],
  supports3D: false,
  publishedLayout: { version: 1, seatCount: 20, capacity: 20 },
};
const room2 = { ...room, id: ROOM_2, name: 'Hall 2' };

const movie = { id: MOVIE_ID, title: 'Stellar Odyssey', slug: 'stellar-odyssey' };
const version = {
  id: VERSION_ID,
  movieId: MOVIE_ID,
  dimension: '2D',
  experience: 'STANDARD',
  audioLanguageCode: 'en',
  subtitleLanguageCode: 'vi',
  status: 'active',
};

const baseMap = (overrides: FetchMap = {}): FetchMap => ({
  '/api/v1/admin/cinemas': () => page([cinema, cinema2]),
  [`/api/v1/admin/cinemas/${CINEMA_ID}/rooms`]: () => page([room, room2]),
  [`/api/v1/admin/cinemas/${cinema2.id}/rooms`]: () => page([]),
  '/api/v1/admin/movies': () => page([movie]),
  [`/api/v1/admin/movies/${MOVIE_ID}/versions`]: () => page([version]),
  'POST /api/v1/admin/showtimes': () =>
    jsonResponse({ success: true, data: { id: 'new-id' }, message: 'OK' }, 201),
  ...overrides,
});

const posts = () =>
  calls.filter(
    (c) =>
      c.method === 'POST' &&
      new URL(c.url, 'http://localhost').pathname === '/api/v1/admin/showtimes',
  );

const draftShowtime: ShowtimeAdmin = {
  id: SHOWTIME_ID,
  cinemaId: CINEMA_ID,
  roomId: ROOM_ID,
  layoutId: 'l1',
  movieId: MOVIE_ID,
  movieVersionId: VERSION_ID,
  status: 'draft',
  phase: 'draft',
  showDate: '2026-12-25',
  startAt: '2026-12-25T19:30:00+07:00',
  prerollMinutes: 10,
  durationMinutes: 140,
  endAt: '2026-12-25T22:00:00+07:00',
  blockedUntil: '2026-12-25T22:15:00+07:00',
  salesOpenAt: null,
  salesCloseAt: '2026-12-25T19:30:00+07:00',
  isOnSale: false,
  publishedAt: null,
  cancelledAt: null,
  cancelReason: null,
  cancelNote: null,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

function renderDialog(user: SessionUser = adminUser) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(
    [{ path: '*', element: <ShowtimeFormDialog open onOpenChange={() => {}} /> }],
    { initialEntries: ['/admin/showtimes'] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router };
}

async function selectOption(trigger: HTMLElement, name: RegExp | string) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name }));
}

/** Fill the whole form up to a valid submit. */
async function fillForm() {
  await selectOption(screen.getByLabelText('Cinema'), 'Rap Demo');
  await selectOption(screen.getByLabelText('Room'), /Hall 1/);
  fireEvent.change(screen.getByPlaceholderText('Search published movies…'), {
    target: { value: 'stel' },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Stellar Odyssey' }));
  await selectOption(screen.getByLabelText('Version'), /2D · STANDARD/);
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-25' } });
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '19:30' } });
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ShowtimeFormDialog', { timeout: 15_000 }, () => {
  it('creates a draft with a +07:00 start time', async () => {
    vi.stubGlobal('fetch', stubFetch(baseMap()));
    const { router } = renderDialog();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Schedule screening' }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].body).toMatchObject({
      roomId: ROOM_ID,
      movieVersionId: VERSION_ID,
      startAt: '2026-12-25T19:30:00+07:00',
      prerollMinutes: 10,
    });
    await waitFor(() => expect(router.state.location.pathname).toBe('/admin/showtimes/new-id'));
  });

  it('clears the room when the cinema changes', async () => {
    vi.stubGlobal('fetch', stubFetch(baseMap()));
    renderDialog();
    await selectOption(screen.getByLabelText('Cinema'), 'Rap Demo');
    await selectOption(screen.getByLabelText('Room'), /Hall 1/);
    await selectOption(screen.getByLabelText('Cinema'), 'Second Cinema');
    // Room select is back to its placeholder.
    expect(screen.getByLabelText('Room')).toHaveTextContent('Select a room');
  });

  it('clears the version when the movie is changed', async () => {
    vi.stubGlobal('fetch', stubFetch(baseMap()));
    renderDialog();
    await selectOption(screen.getByLabelText('Cinema'), 'Rap Demo');
    await selectOption(screen.getByLabelText('Room'), /Hall 1/);
    fireEvent.change(screen.getByPlaceholderText('Search published movies…'), {
      target: { value: 'stel' },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Stellar Odyssey' }));
    await selectOption(screen.getByLabelText('Version'), /2D · STANDARD/);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByLabelText('Version')).toHaveTextContent('Select a movie first');
  });

  it('keeps every field and shows the conflict copy on SCHEDULE_CONFLICT', async () => {
    let conflict = true;
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          'POST /api/v1/admin/showtimes': () =>
            conflict
              ? err(409, 'SHOWTIME.SCHEDULE_CONFLICT', 'overlap', [
                  { field: 'startAt', message: 'overlap' },
                ])
              : jsonResponse({ success: true, data: { id: 'new-id' }, message: 'OK' }, 201),
        }),
      ),
    );
    renderDialog();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Schedule screening' }));

    expect(
      await screen.findAllByText(
        'This room is already booked at this time (including cleanup). Choose another time or room.',
      ),
    ).not.toHaveLength(0);
    // All inputs kept
    expect(screen.getByLabelText('Room')).toHaveTextContent('Hall 1');
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-25');
    expect(screen.getByLabelText('Start time')).toHaveValue('19:30');

    // change room then resubmit succeeds
    conflict = false;
    await selectOption(screen.getByLabelText('Room'), /Hall 2/);
    fireEvent.click(screen.getByRole('button', { name: 'Schedule screening' }));
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1].body).toMatchObject({ roomId: ROOM_2 });
  });

  it('keeps the scheduled time and explains duplicate starts across rooms', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          'POST /api/v1/admin/showtimes': () => err(409, 'SHOWTIME.DUPLICATE_START', 'duplicate'),
        }),
      ),
    );
    renderDialog();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Schedule screening' }));
    await screen.findAllByText(/already starts at this cinema/);
    expect(screen.getByLabelText('Start time')).toHaveValue('19:30');
  });

  it('maps FORMAT_MISMATCH to the version field', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          'POST /api/v1/admin/showtimes': () =>
            err(422, 'SHOWTIME.FORMAT_MISMATCH', 'format', [
              { field: 'movieVersionId', message: 'This room does not support 3D' },
            ]),
        }),
      ),
    );
    renderDialog();
    await fillForm();
    fireEvent.click(screen.getByRole('button', { name: 'Schedule screening' }));
    expect(await screen.findByText('This room does not support 3D')).toBeInTheDocument();
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
  });

  it('shows the Zod message for a start time off the 5-minute step', async () => {
    vi.stubGlobal('fetch', stubFetch(baseMap()));
    renderDialog();
    await fillForm();
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '19:03' } });
    fireEvent.click(screen.getByRole('button', { name: 'Schedule screening' }));
    expect(await screen.findByText('Start on a 5-minute mark')).toBeInTheDocument();
    expect(posts()).toHaveLength(0);
  });

  it('shows an error with retry when the movie search fails', async () => {
    let failed = true;
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          '/api/v1/admin/movies': () => (failed ? err(500, 'X', 'boom') : page([movie])),
        }),
      ),
    );
    renderDialog();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText('No published movies found.')).not.toBeInTheDocument();
    failed = false;
    fireEvent.click(retry);
    expect(await screen.findByRole('button', { name: 'Stellar Odyssey' })).toBeInTheDocument();
  });

  it('refetches the price preview after an edit', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          [`/api/v1/admin/showtimes/${SHOWTIME_ID}/prices`]: () =>
            jsonResponse({
              success: true,
              data: { prices: [{ seatTypeCode: 'STD', amount: 80000 }] },
            }),
          [`PATCH /api/v1/admin/showtimes/${SHOWTIME_ID}`]: () =>
            jsonResponse({ success: true, data: draftShowtime, message: 'OK' }),
        }),
      ),
    );
    useSessionMock.mockReturnValue({ user: adminUser, status: 'authenticated' });
    const queryClient = createTestQueryClient();
    const PreviewProbe = () => {
      usePreviewShowtimePrices(SHOWTIME_ID);
      return null;
    };
    const router = createMemoryRouter(
      [
        {
          path: '*',
          element: (
            <>
              <PreviewProbe />
              <ShowtimeFormDialog
                open
                showtime={draftShowtime}
                movieTitle="Stellar Odyssey"
                onOpenChange={() => {}}
              />
            </>
          ),
        },
      ],
      { initialEntries: [`/admin/showtimes/${SHOWTIME_ID}`] },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const priceCalls = () =>
      calls.filter(
        (c) =>
          c.method === 'GET' &&
          new URL(c.url, 'http://localhost').pathname ===
            `/api/v1/admin/showtimes/${SHOWTIME_ID}/prices`,
      );
    await waitFor(() => expect(priceCalls()).toHaveLength(1));

    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '20:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(priceCalls()).toHaveLength(2));
  });

  it('disables submit while the request is pending', async () => {
    let release!: () => void;
    vi.stubGlobal(
      'fetch',
      stubFetch(
        baseMap({
          'POST /api/v1/admin/showtimes': () =>
            new Promise<Response>((r) => {
              release = () => r(jsonResponse({ success: true, data: { id: 'x' } }, 201));
            }),
        }),
      ),
    );
    renderDialog();
    await fillForm();
    const submit = screen.getByRole('button', { name: 'Schedule screening' });
    fireEvent.click(submit);
    await waitFor(() => expect(submit).toBeDisabled());
    release();
  });
});
