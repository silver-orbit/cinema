import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { MovieVersionsPage } from '@/features/movies/movie-versions-page';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const useSessionMock = vi.mocked(useSession);
const toastMock = vi.mocked(toast);

const MOVIE_ID = '11111111-1111-4111-8111-111111111111';
const moviePath = `/api/v1/admin/movies/${MOVIE_ID}`;
const versionsPath = `${moviePath}/versions`;
const isVersionsUrl = (url: string) => new URL(url, 'http://localhost').pathname === versionsPath;

const adminUser: SessionUser = {
  id: 'u1',
  email: 'admin@example.com',
  fullName: 'Admin',
  phone: null,
  dateOfBirth: null,
  role: 'admin',
  cinemaId: null,
  emailVerified: true,
  createdAt: '2026-01-01T00:00:00Z',
};
const staffUser: SessionUser = { ...adminUser, role: 'staff' };

const movieBody = () =>
  jsonResponse({
    success: true,
    data: {
      id: MOVIE_ID,
      tmdbId: null,
      title: 'Dune: Part Two',
      slug: 'dune-part-two',
      originalTitle: null,
      synopsis: null,
      durationMinutes: 166,
      releaseDate: '2026-03-01',
      ageRating: 'T13',
      posterUrl: null,
      backdropUrl: null,
      trailerUrl: null,
      directorNames: [],
      castNames: [],
      genres: [],
      isFeatured: false,
      status: 'published',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  });

const version = (over: Record<string, unknown> = {}) => ({
  id: 'v-1',
  movieId: MOVIE_ID,
  dimension: '2D',
  experience: 'STANDARD',
  audioLanguageCode: 'en',
  subtitleLanguageCode: 'vi',
  status: 'active',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-05T00:00:00Z',
  ...over,
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const pageBody = (data: unknown[] = [version()], total = data.length) =>
  jsonResponse({
    success: true,
    data,
    meta: { total, page: 1, limit: 20, totalPages: Math.max(1, Math.ceil(total / 20)) },
  });

const errorBody = (code: string, status = 409) =>
  jsonResponse({ success: false, code, message: 'conflict' }, status);

type Handler = (input: string, init?: RequestInit) => Response | Promise<Response> | undefined;

function mockApi(handler: Handler) {
  const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
    const custom = handler(input, init);
    if (custom) return Promise.resolve(custom);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (isVersionsUrl(input) && method === 'GET') {
      return Promise.resolve(pageBody());
    }
    if (input === moviePath && method === 'GET') {
      return Promise.resolve(movieBody());
    }
    return Promise.resolve(jsonResponse({ success: true }));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const requests = (mock: ReturnType<typeof vi.fn>, method: string) =>
  mock.mock.calls.filter(([u, i]) => (i?.method ?? 'GET').toUpperCase() === method && u);

function renderPage(path: string, role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [{ path: '/admin/movies/:id/versions', element: <MovieVersionsPage /> }],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

/** Open the create dialog; also waits for the duplicate-guard full list to resolve. */
async function openAddDialog() {
  fireEvent.click(await screen.findByRole('button', { name: 'Add version' }));
  return await screen.findByRole('dialog');
}

const setSelect = async (dialog: HTMLElement, label: string | RegExp, option: string) => {
  fireEvent.keyDown(within(dialog).getByLabelText(label), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: option }));
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe('MovieVersionsPage', () => {
  it('only allows adding versions after the parent movie loads successfully', async () => {
    let fail!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      fail = resolve;
    });
    let retry = false;
    mockApi((url) => (!retry && url === moviePath ? pending : undefined));
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    const add = () => screen.queryByRole('button', { name: 'Add version' });
    expect(await screen.findByLabelText('Loading movie')).toBeInTheDocument();
    expect(add()).not.toBeInTheDocument();
    fail(errorBody('INTERNAL_ERROR', 500));
    const button = await screen.findByRole('button', { name: 'Try again' });
    expect(add()).not.toBeInTheDocument();
    retry = true;
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: 'Add version' })).toBeInTheDocument();
  });

  it('loads the parent movie and lists versions on a direct URL', async () => {
    mockApi(() => undefined);
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);

    expect(
      await screen.findByRole('heading', { name: 'Versions · Dune: Part Two' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Published')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to movie' })).toHaveAttribute(
      'href',
      `/admin/movies/${MOVIE_ID}`,
    );
    expect(await screen.findByText('2D · STANDARD')).toBeInTheDocument();
    expect(screen.getByText('en')).toBeInTheDocument();
    expect(screen.getByText('vi')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('shows "None" for a version without subtitles', async () => {
    mockApi((input) =>
      isVersionsUrl(input) ? pageBody([version({ subtitleLanguageCode: null })]) : undefined,
    );
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    expect(await screen.findByText('None')).toBeInTheDocument();
  });

  it('shows movie not found for a non-uuid id and fires no requests', async () => {
    const fetchMock = mockApi(() => undefined);
    renderPage('/admin/movies/not-a-uuid/versions');
    expect(await screen.findByText('Movie not found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return to movies' })).toHaveAttribute(
      'href',
      '/admin/movies',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows movie not found on a 404 without requesting versions', async () => {
    const fetchMock = mockApi((input, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (input === moviePath && method === 'GET') {
        return errorBody('MOVIE.NOT_FOUND', 404);
      }
      return undefined;
    });
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    expect(await screen.findByText('Movie not found')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => isVersionsUrl(String(u)))).toBe(false);
  });

  it('shows the versions error state and retries', async () => {
    let fail = true;
    mockApi((input) =>
      isVersionsUrl(input) && fail
        ? jsonResponse({ success: false, code: 'X', message: 'down' }, 503)
        : undefined,
    );
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('2D · STANDARD')).toBeInTheDocument();
  });

  it('distinguishes empty states and clears filters', async () => {
    mockApi((input) => (isVersionsUrl(input) ? pageBody([]) : undefined));
    const { router } = renderPage(`/admin/movies/${MOVIE_ID}/versions?status=inactive`);
    expect(await screen.findByText('No versions match your filters.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(await screen.findByText(/No versions yet/)).toBeInTheDocument();
  });

  it('creates a version, sending null for an empty subtitle', async () => {
    const fetchMock = mockApi((_input, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'POST') {
        return jsonResponse({ success: true, data: version({ id: 'v-9' }) }, 201);
      }
      return undefined;
    });
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    const dialog = await openAddDialog();

    await setSelect(dialog, /Dimension/i, '3D');
    await setSelect(dialog, /Experience/i, 'IMAX');
    fireEvent.change(within(dialog).getByLabelText(/Audio language/i), {
      target: { value: 'EN' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create version' }));

    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Version created'));
    const post = requests(fetchMock, 'POST').at(-1)!;
    expect(post[0]).toBe(versionsPath);
    expect(JSON.parse(post[1]!.body as string)).toEqual({
      dimension: '3D',
      experience: 'IMAX',
      audioLanguageCode: 'en',
      subtitleLanguageCode: null,
      status: 'active',
    });
  });

  it('blocks a duplicate submit client-side, treating null subtitles as equal', async () => {
    // The listed version has no subtitles; the form submits the same combo with subtitle empty.
    const fetchMock = mockApi((input) =>
      isVersionsUrl(input) ? pageBody([version({ subtitleLanguageCode: null })]) : undefined,
    );
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    const dialog = await openAddDialog();
    // Wait until the full list arrives so the guard is armed.
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('limit=100'))).toBe(true),
    );

    fireEvent.change(within(dialog).getByLabelText(/Audio language/i), { target: { value: 'en' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create version' }));

    expect(
      await within(dialog).findByText(
        'This movie already has a version with the same format and languages.',
      ),
    ).toBeInTheDocument();
    expect(requests(fetchMock, 'POST')).toHaveLength(0);
  });

  it('shows the server 409 DUPLICATE error inside the dialog', async () => {
    const fetchMock = mockApi((_input, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'POST') {
        return errorBody('MOVIE_VERSION.DUPLICATE');
      }
      return undefined;
    });
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    const dialog = await openAddDialog();
    fireEvent.change(within(dialog).getByLabelText(/Audio language/i), { target: { value: 'fr' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create version' }));

    expect(
      await within(dialog).findByText(
        'This movie already has a version with the same format and languages.',
      ),
    ).toBeInTheDocument();
    expect(requests(fetchMock, 'POST')).toHaveLength(1);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('edits a version, sending only changed fields and null for a cleared subtitle', async () => {
    const fetchMock = mockApi((_input, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'PATCH') {
        return jsonResponse({ success: true, data: version({ experience: 'IMAX' }) });
      }
      return undefined;
    });
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    fireEvent.click(
      await screen.findByRole('button', { name: /Edit 2D · STANDARD · EN · sub VI/ }),
    );
    const dialog = await screen.findByRole('dialog');
    await setSelect(dialog, /Experience/i, 'IMAX');
    fireEvent.change(within(dialog).getByLabelText(/Subtitles/i), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Version updated'));
    const patch = requests(fetchMock, 'PATCH').at(-1)!;
    expect(patch[0]).toBe('/api/v1/admin/movie-versions/v-1');
    expect(JSON.parse(patch[1]!.body as string)).toEqual({
      experience: 'IMAX',
      subtitleLanguageCode: null,
    });
  });

  it('shows the IN_USE message when editing a version used by screenings', async () => {
    mockApi((_input, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'PATCH') {
        return errorBody('MOVIE_VERSION.IN_USE');
      }
      return undefined;
    });
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    fireEvent.click(await screen.findByRole('button', { name: /Edit 2D/ }));
    const dialog = await screen.findByRole('dialog');
    await setSelect(dialog, /Experience/i, '4DX');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save changes' }));

    expect(
      await within(dialog).findByText(
        "Screenings already use this version, so its format and languages can't change. Deactivate it and add a new version instead.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('deactivates a version and shows SCHEDULED on 409', async () => {
    let fail = true;
    const fetchMock = mockApi((_input, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'PATCH') {
        return fail
          ? errorBody('MOVIE_VERSION.SCHEDULED')
          : jsonResponse({ success: true, data: version({ status: 'inactive' }) });
      }
      return undefined;
    });
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    fireEvent.click(await screen.findByRole('button', { name: /Deactivate 2D/ }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "This version has running or upcoming screenings, so it can't be deactivated.",
      ),
    );
    const patch = requests(fetchMock, 'PATCH').at(-1)!;
    expect(JSON.parse(patch[1]!.body as string)).toEqual({ status: 'inactive' });

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Deactivate 2D/ }));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Version deactivated'));
  });

  it('confirms delete and shows the delete-specific IN_USE message on 409', async () => {
    let fail = true;
    const fetchMock = mockApi((_input, init) => {
      if ((init?.method ?? 'GET').toUpperCase() === 'DELETE') {
        return fail ? errorBody('MOVIE_VERSION.IN_USE') : new Response(null, { status: 204 });
      }
      return undefined;
    });
    renderPage(`/admin/movies/${MOVIE_ID}/versions`);
    fireEvent.click(await screen.findByRole('button', { name: /Delete 2D/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Screenings already use this version, so it can't be deleted. Deactivate it instead.",
      ),
    );

    fail = false;
    fireEvent.click(await screen.findByRole('button', { name: /Delete 2D/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Version deleted'));
    const del = requests(fetchMock, 'DELETE').at(-1)!;
    expect(del[0]).toBe('/api/v1/admin/movie-versions/v-1');
  });

  it('is read-only for staff', async () => {
    mockApi(() => undefined);
    renderPage(`/admin/movies/${MOVIE_ID}/versions`, 'staff');
    expect(await screen.findByText('2D · STANDARD')).toBeInTheDocument();
    expect(screen.getByText('You have read-only access to movie versions.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add version' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Deactivate / })).not.toBeInTheDocument();
  });
});
