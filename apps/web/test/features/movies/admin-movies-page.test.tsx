import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MovieAdminStatus, type MovieAdmin } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { MoviesPage } from '@/features/movies/admin-movies-page';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const useSessionMock = vi.mocked(useSession);
const toastMock = vi.mocked(toast);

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

const staffUser: SessionUser = { ...adminUser, id: 'u2', role: 'staff' };

const sampleMovies: MovieAdmin[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    tmdbId: 1001,
    title: 'Stellar Odyssey',
    slug: 'stellar-odyssey',
    originalTitle: null,
    synopsis: 'Deep space rescue.',
    durationMinutes: 142,
    releaseDate: '2026-12-01',
    ageRating: 'T13',
    posterUrl: 'https://cdn.example.com/stellar.jpg',
    backdropUrl: null,
    trailerUrl: null,
    genres: ['Sci-Fi', 'Adventure'],
    directorNames: ['Director One'],
    castNames: ['Actor One'],
    isFeatured: true,
    status: MovieAdminStatus.published,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    tmdbId: null,
    title: 'Unfinished Draft',
    slug: 'unfinished-draft',
    originalTitle: null,
    synopsis: null,
    durationMinutes: null,
    releaseDate: null,
    ageRating: null,
    posterUrl: null,
    backdropUrl: null,
    trailerUrl: null,
    genres: ['Drama'],
    directorNames: [],
    castNames: [],
    isFeatured: false,
    status: MovieAdminStatus.draft,
    createdAt: '2026-12-02T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
  },
];

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function pageResponse(data = sampleMovies, total = data.length, page = 1) {
  return jsonResponse({
    success: true,
    data,
    meta: {
      total,
      page,
      limit: 20,
      totalPages: Math.max(1, Math.ceil(total / 20)),
      hasNextPage: page * 20 < total,
      hasPreviousPage: page > 1,
    },
  });
}

function renderMovies(initialUrl = '/admin/movies', role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <MoviesPage /> }], {
    initialEntries: [initialUrl],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('MoviesPage', () => {
  it('loads movies with URL filters (status & genre from MOVIE_GENRES) and omits defaults', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(pageResponse()));
    vi.stubGlobal('fetch', fetchMock);

    renderMovies('/admin/movies?q=Stellar&status=published&genre=Sci-Fi');

    expect(await screen.findByText('Stellar Odyssey')).toBeInTheDocument();
    const firstUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(new URL(firstUrl, 'http://localhost').pathname).toBe('/api/v1/admin/movies');
    expect(firstUrl).toContain('q=Stellar');
    expect(firstUrl).toContain('status=published');
    expect(firstUrl).toContain('genre=Sci-Fi');

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      const lastUrl = String(fetchMock.mock.calls.at(-1)?.[0]);
      expect(lastUrl).not.toContain('genre=');
      expect(lastUrl).not.toContain('status=');
      expect(lastUrl).not.toContain('q=');
    });
  });

  it('hides create and lifecycle buttons for staff (read-only)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => Promise.resolve(pageResponse())),
    );

    renderMovies('/admin/movies', 'staff');

    expect(await screen.findByText('Stellar Odyssey')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'New movie' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Publish/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Archive/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View Stellar Odyssey' })).toHaveAttribute(
      'href',
      `/admin/movies/${sampleMovies[0].id}`,
    );
  });

  it('shows specific missing requirements when quick publish fails with MOVIE.INCOMPLETE', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (input === `/api/v1/admin/movies/${sampleMovies[1].id}/publish` && method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'MOVIE.INCOMPLETE',
              message: 'Missing required fields',
              errors: [
                { field: 'durationMinutes', message: 'Required' },
                { field: 'posterUrl', message: 'Required' },
                { field: 'versions', message: 'Required' },
              ],
            },
            422,
          ),
        );
      }
      return Promise.resolve(pageResponse());
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMovies('/admin/movies', 'admin');

    expect(await screen.findByText('Unfinished Draft')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish Unfinished Draft' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));

    expect(await screen.findByText(/cannot be published yet/i)).toBeInTheDocument();
    expect(screen.getByText('Duration (minutes)')).toBeInTheDocument();
    expect(screen.getByText('Poster URL')).toBeInTheDocument();
    expect(screen.getByText('At least one active movie version')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Manage movie versions' })).toHaveAttribute(
      'href',
      `/admin/movies/${sampleMovies[1].id}/versions`,
    );
  });

  it('rejects archiving a scheduled movie with a clear MOVIE.SCHEDULED message', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (input === `/api/v1/admin/movies/${sampleMovies[0].id}/archive` && method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              code: 'MOVIE.SCHEDULED',
              message: 'Cancel or finish screenings before archiving',
            },
            409,
          ),
        );
      }
      return Promise.resolve(pageResponse());
    });
    vi.stubGlobal('fetch', fetchMock);

    renderMovies('/admin/movies', 'admin');

    expect(await screen.findByText('Stellar Odyssey')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Archive Stellar Odyssey' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));

    expect(
      await screen.findByText(
        /Cannot archive "Stellar Odyssey" while running or upcoming screenings/i,
      ),
    ).toBeInTheDocument();
    expect(toastMock.error).toHaveBeenCalled();
  });

  it('preserves typed search keyword when typing and waiting for debounce', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(pageResponse()));
    vi.stubGlobal('fetch', fetchMock);

    const { router } = renderMovies('/admin/movies', 'admin');
    expect(await screen.findByText('Stellar Odyssey')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'Odyssey' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });

    expect(router.state.location.search).toContain('q=Odyssey');
  });
});
