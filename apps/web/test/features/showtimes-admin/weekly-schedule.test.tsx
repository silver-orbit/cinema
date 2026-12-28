import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowtimeSchedule } from '@/api/generated/model';
import { useSession } from '@/features/auth/session';
import { ShowtimesAdminPage } from '@/features/showtimes-admin/showtimes-admin-page';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  cinemaAdmin,
  CINEMA_ID,
  err,
  makeSchedule,
  page,
  room,
  stubFetch,
} from './showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({ useSession: vi.fn(), signOut: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();
const screening = (date: string, overrides: Partial<ShowtimeSchedule> = {}) =>
  makeSchedule({
    id: crypto.randomUUID(),
    showDate: date,
    startAt: at(date, '10:00'),
    endAt: at(date, '12:30'),
    blockedUntil: at(date, '12:45'),
    ...overrides,
  });
const other = {
  movieId: 'm2',
  movieVersionId: 'v2',
  movie: { id: 'm2', title: 'Quiet Harbor', slug: 'quiet-harbor', posterUrl: null },
};
const version = { ...makeSchedule().version, isActive: true };
const createBulk = vi.fn<() => Response | Promise<Response>>();
let saved: ShowtimeSchedule[];

function renderTimeline() {
  vi.stubGlobal(
    'fetch',
    stubFetch({
      '/api/v1/admin/showtimes': () => page(saved),
      '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
      [`/api/v1/admin/cinemas/${CINEMA_ID}/rooms`]: () => page([room]),
      '/api/v1/admin/movies': () =>
        page([{ id: 'm1', title: 'Stellar Odyssey', durationMinutes: 140 }]),
      '/api/v1/admin/movies/m1/versions': () => page([version]),
      'POST /api/v1/admin/showtimes/bulk': () => createBulk(),
    }),
  );
  const router = createMemoryRouter(
    [
      { path: '/admin/showtimes', element: <ShowtimesAdminPage /> },
      { path: '/admin/movies', element: <h1>Movies</h1> },
    ],
    { initialEntries: ['/admin/showtimes?view=timeline'] },
  );
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const shownDays = () =>
  screen.getAllByRole('button', { name: /^View / }).map((day) => day.getAttribute('aria-label'));

async function addScreening(time = '15:00') {
  const start = await screen.findByRole('button', { name: 'Add screenings' });
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.click(start);
  await screen.findByRole('option', { name: /Stellar Odyssey \(140/ });
  fireEvent.change(screen.getByLabelText('Movie'), { target: { value: 'm1' } });
  await screen.findByRole('option', { name: /English audio/ });
  fireEvent.change(screen.getByLabelText('Version'), { target: { value: 'v1' } });
  fireEvent.change(screen.getByLabelText('Room'), { target: { value: room.id } });
  fireEvent.change(screen.getByLabelText('Time (VN)'), { target: { value: time } });
  click('Add at time');
  await screen.findByText('1 unsaved, 100 max');
}

beforeEach(() => {
  // A Friday, so three days reach the end of the business week.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(at('2027-01-08', '09:00')) });
  vi.mocked(useSession).mockReturnValue({ user: adminUser, status: 'authenticated' });
  saved = [];
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('WeeklySchedule', () => {
  it('steps through three days without skipping any, and returns to today', async () => {
    renderTimeline();
    await screen.findByText('Room 1');
    click('3 Days');
    expect(shownDays()).toEqual(['View 2027-01-08', 'View 2027-01-09', 'View 2027-01-10']);
    click('Next 3 days');
    await waitFor(() =>
      expect(shownDays()).toEqual(['View 2027-01-11', 'View 2027-01-12', 'View 2027-01-13']),
    );
    click('Previous 3 days');
    await waitFor(() => expect(shownDays()[2]).toBe('View 2027-01-10'));
    click('Previous 3 days');
    expect(shownDays()[2]).toBe('View 2027-01-07');
    click('Previous 3 days');
    expect(shownDays()[0]).toBe('View 2027-01-04');
    click('Today');
    expect(shownDays()).toContain('View 2027-01-08');
  });

  it('keeps the highlighted movie selected on a day without it', async () => {
    saved = [screening('2027-01-08'), screening('2027-01-09', other)];
    renderTimeline();
    const highlight = await screen.findByLabelText('Highlight movie');
    await within(highlight).findByRole('option', { name: 'Quiet Harbor' });
    fireEvent.change(highlight, { target: { value: 'm1' } });
    click('Next day');
    expect(highlight).toHaveDisplayValue('Stellar Odyssey');
    fireEvent.change(highlight, { target: { value: '' } });
    expect(highlight).toHaveDisplayValue('All movies');
  });

  it('keeps a refused batch with the reason next to its row', async () => {
    createBulk.mockImplementation(() =>
      err(409, 'SHOWTIME.SCHEDULE_CONFLICT', 'raw', [
        { field: 'items.0.startAt', code: 'SHOWTIME.SCHEDULE_CONFLICT', message: 'raw' },
      ]),
    );
    renderTimeline();
    await addScreening();
    click('Review');
    click('Confirm create drafts');
    await screen.findByText(/^No screenings changed/);
    click('Back');
    expect(screen.getByText(/^This room is already booked at this time/)).toBeInTheDocument();
    click('Remove');
    expect(screen.queryByText(/unsaved, 100 max/)).not.toBeInTheDocument();
  });

  it('still recognises its own screenings after a lost answer and a closed dialog', async () => {
    createBulk.mockImplementation(() => {
      saved = [screening('2027-01-08', { startAt: at('2027-01-08', '15:00') })];
      return Promise.reject(new TypeError('Failed to fetch'));
    });
    renderTimeline();
    await addScreening();
    click('Review');
    click('Confirm create drafts');
    await screen.findByText(/^Result unknown/);
    click('Back');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled());
    click('Review');
    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
    click('Remove 1 existing');
    expect(screen.queryByText(/unsaved, 100 max/)).not.toBeInTheDocument();
  });

  it('asks before leaving or discarding unsaved screenings', async () => {
    const router = renderTimeline();
    await addScreening();
    void router.navigate('/admin/movies');
    const dialog = await screen.findByRole('dialog', { name: 'Discard unsaved screenings?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('1 unsaved, 100 max')).toBeInTheDocument();

    void router.navigate('/admin/movies');
    fireEvent.click(await screen.findByRole('button', { name: 'Discard screenings' }));
    expect(await screen.findByRole('heading', { name: 'Movies' })).toBeInTheDocument();
  });
});
