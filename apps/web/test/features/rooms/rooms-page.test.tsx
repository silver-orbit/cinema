import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CinemaAdminStatus, RoomStatus, type CinemaAdmin, type Room } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { RoomsPage } from '@/features/rooms/rooms-page';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const useSessionMock = vi.mocked(useSession);
const toastMock = vi.mocked(toast);

const CINEMA_ID = '11111111-1111-4111-8111-111111111111';
const ROOM_URL = `/api/v1/admin/cinemas/${CINEMA_ID}/rooms`;
const CINEMA_URL = `/api/v1/admin/cinemas/${CINEMA_ID}`;

const adminUser: SessionUser = {
  id: 'u1',
  email: 'admin@cinema.local',
  fullName: 'Admin',
  phone: null,
  dateOfBirth: null,
  role: 'admin',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};

const staffUser: SessionUser = {
  ...adminUser,
  id: 'u2',
  role: 'staff',
  cinemaId: CINEMA_ID,
};

const cinema: CinemaAdmin = {
  id: CINEMA_ID,
  name: 'CTS Landmark 81',
  slug: 'cts-landmark-81',
  streetAddress: '720A Điện Biên Phủ',
  ward: 'Phường Thạnh Mỹ Tây',
  province: 'TP. Hồ Chí Minh',
  phone: '1900 1234',
  status: CinemaAdminStatus.active,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    id: 'r1',
    cinemaId: CINEMA_ID,
    code: 'S1',
    name: 'Screen 1',
    experiences: ['STANDARD'],
    supports3D: false,
    status: RoomStatus.draft,
    sellable: false,
    publishedLayout: null,
    createdAt: '2026-12-05T00:00:00Z',
    updatedAt: '2026-12-05T00:00:00Z',
    ...overrides,
  };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse(data: Room[], total = data.length) {
  return jsonResponse({
    success: true,
    data,
    meta: {
      total,
      page: 1,
      limit: 20,
      totalPages: Math.max(1, Math.ceil(total / 20)),
      hasNextPage: false,
      hasPreviousPage: false,
    },
  });
}

function stubFetchForList(rooms: Room[] = [makeRoom()]) {
  return vi.fn().mockImplementation((url: string) => {
    if (String(url) === CINEMA_URL) {
      return Promise.resolve(jsonResponse({ success: true, data: cinema }));
    }
    return Promise.resolve(pageResponse(rooms));
  });
}

function renderPage(
  initialUrl = `/admin/cinemas/${CINEMA_ID}/rooms`,
  role: 'admin' | 'staff' = 'admin',
) {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: '/admin/cinemas/:id/rooms', element: <RoomsPage /> }],
    { initialEntries: [initialUrl] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

async function openActions(code: string) {
  const trigger = screen.getByRole('button', { name: `Actions for ${code}` });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  await screen.findByRole('menuitem', { name: 'Layout versions' });
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RoomsPage', () => {
  it('loads the parent cinema and rooms on a direct URL with a back link', async () => {
    const fetchMock = stubFetchForList();
    vi.stubGlobal('fetch', fetchMock);

    renderPage();

    expect(await screen.findByRole('heading', { name: 'Rooms · CTS Landmark 81' }));
    expect(screen.getByRole('link', { name: 'Back to cinema' })).toHaveAttribute(
      'href',
      `/admin/cinemas/${CINEMA_ID}`,
    );
    expect(await screen.findByText('Screen 1')).toBeInTheDocument();
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls.some((u) => u === CINEMA_URL)).toBe(true);
    expect(urls.some((u) => u.startsWith(ROOM_URL))).toBe(true);
  });

  it('hides Add room while the cinema loads and after a server error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: false }, 500)));
    renderPage();
    expect(screen.queryByRole('button', { name: 'Add room' })).not.toBeInTheDocument();
    await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('button', { name: 'Add room' })).not.toBeInTheDocument();
  });

  it.each([RoomStatus.draft, RoomStatus.active, RoomStatus.inactive])(
    'keeps %s rooms read-only in a closed cinema',
    async (status) => {
      const fetchMock = stubFetchForList([makeRoom({ status })]);
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ success: true, data: { ...cinema, status: CinemaAdminStatus.closed } }),
      );
      vi.stubGlobal('fetch', fetchMock);
      renderPage();
      await screen.findByText('Screen 1');
      expect(screen.queryByRole('button', { name: 'Add room' })).not.toBeInTheDocument();
      await openActions('S1');
      expect(screen.getAllByRole('menuitem')).toHaveLength(1);
    },
  );

  it('shows not-found for an invalid cinema id without requesting rooms', async () => {
    const fetchMock = vi.fn().mockResolvedValue(pageResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    renderPage('/admin/cinemas/not-a-uuid/rooms');

    expect(await screen.findByText('Cinema not found')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows not-found when the cinema returns 404 and skips the rooms request', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (String(url) === CINEMA_URL) {
        return Promise.resolve(
          jsonResponse({ success: false, code: 'CINEMA.NOT_FOUND', message: 'Not found' }, 404),
        );
      }
      return Promise.resolve(pageResponse([]));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();

    expect(await screen.findByText('Cinema not found')).toBeInTheDocument();
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls.every((u) => !u.startsWith(ROOM_URL))).toBe(true);
  });

  it('shows empty state and retries after a list error', async () => {
    let roomsResponded = false;
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (String(url) === CINEMA_URL) {
        return Promise.resolve(jsonResponse({ success: true, data: cinema }));
      }
      if (!roomsResponded) {
        return Promise.reject(new Error('network'));
      }
      return Promise.resolve(pageResponse([makeRoom()]));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).startsWith(ROOM_URL))).toBe(true),
    );
    roomsResponded = true;
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Screen 1')).toBeInTheDocument();
  });

  it('shows empty state with Clear filters when a filter matches nothing', async () => {
    vi.stubGlobal('fetch', stubFetchForList([]));

    renderPage(`/admin/cinemas/${CINEMA_ID}/rooms?status=active`);

    expect(await screen.findByText('No rooms match your filters.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(
      await screen.findByText('No rooms yet. Add the first room to set up screenings.'),
    ).toBeInTheDocument();
  });

  it('shows capacity and active seats separately from the published layout', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetchForList([
        makeRoom({
          publishedLayout: { layoutId: 'l1', version: 3, seatCount: 88, capacity: 96 },
        }),
      ]),
    );

    renderPage();

    expect(await screen.findByText(/Active seats 88/)).toBeInTheDocument();
    expect(screen.getByText(/Capacity 96 · Layout v3/)).toBeInTheDocument();
  });

  it('shows inline code error on ROOM.CODE_TAKEN and keeps inputs', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'ROOM.CODE_TAKEN',
              message: 'Code taken',
              errors: [
                { field: 'code', message: 'This cinema already has a room with that code.' },
              ],
            },
            409,
          ),
        );
      }
      if (String(url) === CINEMA_URL) {
        return Promise.resolve(jsonResponse({ success: true, data: cinema }));
      }
      return Promise.resolve(pageResponse([]));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    await screen.findByRole('button', { name: 'Add room' });
    fireEvent.click(screen.getByRole('button', { name: 'Add room' }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/^Code/i), { target: { value: 'S1' } });
    fireEvent.change(within(dialog).getByLabelText(/^Name/i), { target: { value: 'Dup' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create room' }));

    expect(
      await within(dialog).findByText('This cinema already has a room with that code.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Code/i)).toHaveValue('S1');
    expect(within(dialog).getByLabelText(/^Name/i)).toHaveValue('Dup');
  });

  it('shows NO_PUBLISHED_LAYOUT message with editor link on activate', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'PATCH') {
        return Promise.resolve(
          jsonResponse(
            { success: false, code: 'ROOM.NO_PUBLISHED_LAYOUT', message: 'No published layout' },
            422,
          ),
        );
      }
      if (String(url) === CINEMA_URL) {
        return Promise.resolve(jsonResponse({ success: true, data: cinema }));
      }
      return Promise.resolve(pageResponse([makeRoom()]));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    await screen.findByText('Screen 1');
    await openActions('S1');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Activate' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Activate' }));

    expect(
      await screen.findByText(/Publish a seat layout before activating this room/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the layout editor' })).toHaveAttribute(
      'href',
      '/admin/rooms/r1/layout',
    );
  });

  it('shows SCHEDULED message on deactivate', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'PATCH') {
        return Promise.resolve(
          jsonResponse({ success: false, code: 'ROOM.SCHEDULED', message: 'Scheduled' }, 409),
        );
      }
      if (String(url) === CINEMA_URL) {
        return Promise.resolve(jsonResponse({ success: true, data: cinema }));
      }
      return Promise.resolve(pageResponse([makeRoom({ status: RoomStatus.active })]));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    await screen.findByText('Screen 1');
    await openActions('S1');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate' }));

    expect(await screen.findByText(/can't be deactivated or closed/i)).toBeInTheDocument();
  });

  it('keeps edit dialog input on SCHEDULED 409', async () => {
    const room = makeRoom({
      status: RoomStatus.inactive,
      experiences: ['STANDARD', 'IMAX'],
    });
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'PATCH') {
        return Promise.resolve(
          jsonResponse({ success: false, code: 'ROOM.SCHEDULED', message: 'Scheduled' }, 409),
        );
      }
      if (String(url) === CINEMA_URL) {
        return Promise.resolve(jsonResponse({ success: true, data: cinema }));
      }
      return Promise.resolve(pageResponse([room]));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    await screen.findByText('Screen 1');
    await openActions('S1');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const dialog = await screen.findByRole('dialog');

    // Remove IMAX to narrow experiences → API rejects with SCHEDULED
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'IMAX' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(
      await within(dialog).findByText(/screenings need the formats you removed/i),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Name/i)).toHaveValue('Screen 1');
    expect(within(dialog).getByRole('checkbox', { name: 'IMAX' })).not.toBeChecked();
  });

  it('offers Delete only for draft rooms', async () => {
    vi.stubGlobal(
      'fetch',
      stubFetchForList([
        makeRoom({ id: 'r1', code: 'S1', status: RoomStatus.draft }),
        makeRoom({ id: 'r2', code: 'S2', name: 'Screen 2', status: RoomStatus.active }),
      ]),
    );

    renderPage();
    await screen.findByText('Screen 1');
    await openActions('S1');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await openActions('S2');
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('shows read-only view for staff', async () => {
    vi.stubGlobal('fetch', stubFetchForList());

    renderPage(`/admin/cinemas/${CINEMA_ID}/rooms`, 'staff');

    expect(await screen.findByText('Screen 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add room' })).not.toBeInTheDocument();
    await openActions('S1');
    expect(screen.getByRole('menuitem', { name: 'Layout versions' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('menuitem', { name: 'Layout versions' })).not.toBeInTheDocument(),
    );
    expect(screen.getByText(/read-only access to rooms/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View seat layout for S1' })).toHaveAttribute(
      'href',
      '/admin/rooms/r1/layout',
    );
  });

  it('deletes a draft room via confirm dialog', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'DELETE') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      if (String(url) === CINEMA_URL) {
        return Promise.resolve(jsonResponse({ success: true, data: cinema }));
      }
      return Promise.resolve(pageResponse([makeRoom()]));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderPage();
    await screen.findByText('Screen 1');
    await openActions('S1');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith('Room deleted');
      const deletes = fetchMock.mock.calls.filter(
        ([, init]) => (init?.method ?? 'GET').toUpperCase() === 'DELETE',
      );
      expect(deletes[0]?.[0]).toBe('/api/v1/admin/rooms/r1');
    });
  });
});
