import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MovieAdminStatus, type MovieAdmin } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';
import { useSession } from '@/features/auth/session';
import { MovieDetailPage } from '@/features/movies/movie-detail-page';

vi.mock('@/features/auth/session', () => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
}));

const useSessionMock = vi.mocked(useSession);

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

const sampleMovie: MovieAdmin = {
  id: '11111111-1111-4111-8111-111111111111',
  tmdbId: null,
  title: 'Crimson Horizon',
  slug: 'crimson-horizon',
  originalTitle: null,
  synopsis: 'Storm rescue.',
  durationMinutes: 126,
  releaseDate: '2026-12-10',
  ageRating: 'P',
  posterUrl: 'https://cdn.example.com/crimson.jpg',
  backdropUrl: null,
  trailerUrl: null,
  genres: ['Drama', 'Action'],
  directorNames: [],
  castNames: [],
  isFeatured: false,
  status: MovieAdminStatus.published,
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: '2026-12-10T00:00:00Z',
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function renderDetail(path: string, role: 'admin' | 'staff' = 'admin') {
  useSessionMock.mockReturnValue({
    user: role === 'admin' ? adminUser : staffUser,
    status: 'authenticated',
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '/admin/movies/:id', element: <MovieDetailPage /> }], {
    initialEntries: [path],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MovieDetailPage', () => {
  it('shows Movie not found immediately for an invalid UUID without fetching', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderDetail('/admin/movies/not-a-uuid', 'admin');

    expect(screen.getByRole('heading', { name: 'Movie not found' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows Movie not found on 404 MOVIE.NOT_FOUND', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ success: false, code: 'MOVIE.NOT_FOUND', message: 'Not found' }, 404),
        ),
    );

    renderDetail('/admin/movies/99999999-9999-4999-8999-999999999999', 'admin');

    expect(await screen.findByRole('heading', { name: 'Movie not found' })).toBeInTheDocument();
  });

  it('recovers from a transient 503 error via Try again and opens read-only for staff', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() => {
        calls += 1;
        if (calls === 1) {
          return Promise.resolve(
            jsonResponse({ success: false, code: 'SERVICE_UNAVAILABLE', message: 'Down' }, 503),
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: sampleMovie }));
      }),
    );

    renderDetail(`/admin/movies/${sampleMovie.id}`, 'staff');

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Crimson Horizon' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Title/i)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
  });

  it('disables Publish while the form has unsaved edits and re-enables it once saved', async () => {
    let currentMovie: MovieAdmin = {
      ...sampleMovie,
      status: MovieAdminStatus.draft,
      durationMinutes: null,
    };

    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as Partial<MovieAdmin>;
        currentMovie = { ...currentMovie, ...body };
        return Promise.resolve(jsonResponse({ success: true, data: currentMovie }));
      }
      return Promise.resolve(jsonResponse({ success: true, data: currentMovie }));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderDetail(`/admin/movies/${sampleMovie.id}`, 'admin');

    expect(await screen.findByRole('heading', { name: 'Crimson Horizon' })).toBeInTheDocument();

    const publishBtn = screen.getByRole('button', { name: 'Publish movie' });
    expect(publishBtn).toBeEnabled();
    expect(screen.queryByText('Save changes before publishing')).not.toBeInTheDocument();

    // Editing a field locks Publish and shows the save-before-publishing hint.
    fireEvent.change(screen.getByLabelText(/^Duration/i), { target: { value: '126' } });
    expect(publishBtn).toBeDisabled();
    expect(publishBtn).toHaveAttribute('title', 'Save changes before publishing');
    expect(screen.getByText('Save changes before publishing')).toBeInTheDocument();

    // Saving updates the cached movie and unlocks Publish again.
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(publishBtn).toBeEnabled());
    expect(screen.queryByText('Save changes before publishing')).not.toBeInTheDocument();
    expect(publishBtn).not.toHaveAttribute('title');
  });
});
