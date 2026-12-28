import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowtimeSchedule } from '@/api/generated/model';
import { useSession, type SessionUser } from '@/features/auth/session';
import { ShowtimesAdminPage } from '@/features/showtimes-admin/showtimes-admin-page';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { createTestQueryClient } from '../../render';
import {
  adminUser,
  calls,
  cinemaAdmin,
  CINEMA_ID,
  jsonResponse,
  makeSchedule,
  managerUser,
  page,
  room,
  ROOM_ID,
  staffUser,
  stubFetch,
  type FetchMap,
} from './showtimes-admin.mocks';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const useSessionMock = vi.mocked(useSession);

const listCalls = () =>
  calls.filter(
    (c) =>
      c.method === 'GET' &&
      new URL(c.url, 'http://localhost').pathname === '/api/v1/admin/showtimes',
  );

const defaultMap = (showtimes: ShowtimeSchedule[] = [makeSchedule()]): FetchMap => ({
  '/api/v1/admin/showtimes': () => page(showtimes),
  '/api/v1/admin/cinemas': () => page([cinemaAdmin]),
  [`/api/v1/admin/cinemas/${CINEMA_ID}/rooms`]: () => page([room]),
});

function renderPage(url = '/admin/showtimes', user: SessionUser = adminUser) {
  useSessionMock.mockReturnValue({ user, status: 'authenticated' });
  const queryClient = createTestQueryClient();
  const router = createMemoryRouter(
    [{ path: '/admin/showtimes', element: <ShowtimesAdminPage /> }],
    { initialEntries: [url] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

async function selectOption(trigger: HTMLElement, name: RegExp | string) {
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name }));
}

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ShowtimesAdminPage', () => {
  it('shows empty rooms to staff but never exposes batch commands', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap([])));
    renderPage('/admin/showtimes', staffUser);
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
    expect(await screen.findByText('Room 1')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Cinema' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Add screenings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Select page' })).not.toBeInTheDocument();
  });

  it('blocks scheduling if a week is incomplete', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        '/api/v1/admin/showtimes': () =>
          jsonResponse({ data: [], meta: { page: 1, total: 3, totalPages: 1 } }),
      }),
    );
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Timeline' }));
    expect(await screen.findByText(/Schedule incomplete/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add screenings' })).toBeDisabled();
  });

  it('retains selections across list pages, clears on filter changes and never submits invalid drafts', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        '/api/v1/admin/showtimes': () =>
          jsonResponse({
            data: [makeSchedule({ startAt: '2020-01-01T10:00:00Z' })],
            meta: { page: 1, total: 21, totalPages: 2 },
          }),
      }),
    );
    const { router } = renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Select page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(screen.getByRole('button', { name: 'Confirm publish' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await router.navigate('/admin/showtimes?page=2');
    await waitFor(() => expect(listCalls().at(-1)?.url).toContain('page=2'));
    await waitFor(() => expect(screen.getByText('1 selected / 100')).toBeInTheDocument());
    await router.navigate('/admin/showtimes?status=draft');
    await waitFor(() => expect(screen.queryByText(/selected/)).not.toBeInTheDocument());
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('shows the new time of a selected screening after it was edited', async () => {
    let row = makeSchedule();
    vi.stubGlobal(
      'fetch',
      stubFetch({ ...defaultMap(), '/api/v1/admin/showtimes': () => page([row]) }),
    );
    const { queryClient } = renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Select page' }));
    row = makeSchedule({ startAt: '2026-12-20T21:00:00+07:00' });
    await queryClient.invalidateQueries();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('21:00');
  });

  it('keeps the batch on lost response and reloads before retry', async () => {
    const map = defaultMap();
    map['POST /api/v1/admin/showtimes/bulk/delete'] = () => {
      throw new TypeError('Failed to fetch');
    };
    vi.stubGlobal('fetch', stubFetch(map));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Select page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    const reload = await screen.findByRole('button', { name: 'Reload schedule' });
    const before = listCalls().length;
    fireEvent.click(reload);
    expect(await screen.findByText(/Schedule reloaded/)).toBeInTheDocument();
    expect(listCalls().length).toBeGreaterThan(before);
    expect(screen.getByRole('button', { name: 'Confirm delete' })).toBeEnabled();
  });

  it('renders the filter row and rows for an admin', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage();

    expect(await screen.findByText('Stellar Odyssey')).toBeInTheDocument();
    expect(screen.getByText('Rap Demo · Room 1')).toBeInTheDocument();
    expect(screen.getByText('Layout v3')).toBeInTheDocument();
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByText('Opens: default')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New screening' })).toBeInTheDocument();

    const params = new URL(listCalls()[0].url, 'http://localhost').searchParams;
    expect(params.get('from')).toBe(businessToday());
    expect(params.get('to')).toBeTruthy();
    expect(params.get('cinemaId')).toBeNull();
  });

  it('updates the URL and request when the status filter changes', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage();
    await screen.findByText('Stellar Odyssey');

    await selectOption(screen.getByLabelText('Status'), 'Published');
    await waitFor(() =>
      expect(
        listCalls().some(
          (c) => new URL(c.url, 'http://localhost').searchParams.get('status') === 'published',
        ),
      ).toBe(true),
    );
  });

  it('updates the URL and request when the cinema and room filters change', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    const { router } = renderPage();
    await screen.findByText('Stellar Odyssey');

    await selectOption(screen.getByLabelText('Cinema'), 'Rap Demo');
    await waitFor(() => expect(router.state.location.search).toContain(`cinemaId=${CINEMA_ID}`));
    await selectOption(screen.getByLabelText('Room'), 'Room 1');
    await waitFor(() => expect(router.state.location.search).toContain(`roomId=${ROOM_ID}`));
    await waitFor(() =>
      expect(
        listCalls().some(
          (c) => new URL(c.url, 'http://localhost').searchParams.get('roomId') === ROOM_ID,
        ),
      ).toBe(true),
    );
  });

  it('clears roomId when the cinema changes', async () => {
    const other = {
      ...cinemaAdmin,
      id: '99999999-9999-4999-8999-999999999999',
      name: 'Other',
    };
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        '/api/v1/admin/cinemas': () => page([cinemaAdmin, other]),
      }),
    );
    const { router } = renderPage(`/admin/showtimes?cinemaId=${CINEMA_ID}&roomId=${ROOM_ID}`);
    await screen.findByText('Stellar Odyssey');

    await selectOption(screen.getByLabelText('Cinema'), 'Other');
    await waitFor(() => {
      const params = new URLSearchParams(router.state.location.search);
      expect(params.get('cinemaId')).toBe('99999999-9999-4999-8999-999999999999');
      expect(params.get('roomId')).toBeNull();
    });
  });

  it('locks a manager to their own cinema and never sends another cinemaId', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage('/admin/showtimes', managerUser);
    await screen.findByText('Stellar Odyssey');

    expect(screen.getByLabelText('Cinema')).toBeDisabled();
    for (const c of listCalls()) {
      expect(new URL(c.url, 'http://localhost').searchParams.get('cinemaId')).toBe(CINEMA_ID);
    }
    expect(screen.getByRole('button', { name: 'New screening' })).toBeInTheDocument();
  });

  it('lets a manager filter by a room of their own cinema', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    const { router } = renderPage('/admin/showtimes', managerUser);
    await screen.findByText('Stellar Odyssey');

    await selectOption(screen.getByLabelText('Room'), 'Room 1');
    await waitFor(() => expect(router.state.location.search).toContain(`roomId=${ROOM_ID}`));
    expect(router.state.location.search).not.toContain('cinemaId=');
    await waitFor(() =>
      expect(
        listCalls().some((c) => {
          const params = new URL(c.url, 'http://localhost').searchParams;
          return params.get('roomId') === ROOM_ID && params.get('cinemaId') === CINEMA_ID;
        }),
      ).toBe(true),
    );
    // The selection stays — it is not dropped once the rooms list has loaded.
    expect(screen.getByLabelText('Room')).toHaveTextContent('Room 1');
  });

  it('drops a saved roomId that is not in the cinema', async () => {
    const gone = '88888888-8888-4888-8888-888888888888';
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    const { router } = renderPage(`/admin/showtimes?cinemaId=${CINEMA_ID}&roomId=${gone}`);
    await screen.findByText('Stellar Odyssey');
    await waitFor(() =>
      expect(new URLSearchParams(router.state.location.search).get('roomId')).toBeNull(),
    );
  });

  it('shows staff a read-only table', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage('/admin/showtimes', staffUser);
    await screen.findByText('Stellar Odyssey');

    expect(screen.queryByRole('button', { name: 'New screening' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Actions for/ })).not.toBeInTheDocument();
    expect(screen.getByText('You have read-only access to showtimes.')).toBeInTheDocument();
  });

  it('shows a clamp hint when the range was adjusted', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage('/admin/showtimes?from=2026-12-01&to=2027-01-15');
    expect(
      await screen.findByText('The date range was adjusted to at most 31 days.'),
    ).toBeInTheDocument();
    const params = new URL(listCalls()[0].url, 'http://localhost').searchParams;
    expect(params.get('to')).toBe('2026-12-31');
  });

  it('shows an order hint when the end date was before the start date', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    renderPage('/admin/showtimes?from=2026-12-10&to=2026-12-05');
    expect(
      await screen.findByText(
        'The end date was before the start date, so it was set to the start date.',
      ),
    ).toBeInTheDocument();
  });

  it('resets the dates along with the other filters', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap()));
    const { router } = renderPage(
      `/admin/showtimes?from=2026-12-01&to=2026-12-05&status=draft&cinemaId=${CINEMA_ID}`,
    );
    await screen.findByText('Stellar Odyssey');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() =>
      expect(new URLSearchParams(router.state.location.search).toString()).toBe(''),
    );
  });

  it('clamps an out-of-range page back to the last page', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        '/api/v1/admin/showtimes': () =>
          jsonResponse({
            success: true,
            data: [makeSchedule()],
            meta: { page: 2, limit: 20, total: 21, totalPages: 1 },
          }),
      }),
    );
    const { router } = renderPage('/admin/showtimes?page=2');
    await screen.findByText('Stellar Odyssey');
    await waitFor(() =>
      expect(new URLSearchParams(router.state.location.search).get('page')).toBeNull(),
    );
  });

  it('shows the business day under a post-midnight start', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetch(
        defaultMap([
          makeSchedule({ showDate: '2026-12-20', startAt: '2026-12-21T01:30:00+07:00' }),
        ]),
      ),
    );
    renderPage();
    expect(await screen.findByText(/Business day 20\/12\/2026/)).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    vi.stubGlobal('fetch', stubFetch(defaultMap([])));
    renderPage();
    expect(await screen.findByText('No screenings in this date range.')).toBeInTheDocument();
  });

  it('shows an error with retry when the list fails', async () => {
    let failed = true;
    vi.stubGlobal(
      'fetch',
      stubFetch({
        ...defaultMap(),
        '/api/v1/admin/showtimes': () =>
          failed
            ? jsonResponse({ success: false, code: 'X', message: 'boom' }, 500)
            : page([makeSchedule()]),
      }),
    );
    renderPage();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    failed = false;
    fireEvent.click(retry);
    expect(await screen.findByText('Stellar Odyssey')).toBeInTheDocument();
  });
});
