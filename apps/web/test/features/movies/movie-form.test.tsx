import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MovieAdminStatus, type MovieAdmin } from '@/api/generated/model';
import { MovieForm } from '@/features/movies/movie-form';
import type { TmdbImportClient } from '@/features/movies/tmdb-prefill';
import { i18n } from '@/i18n';

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const toastMock = vi.mocked(toast);

const draftMovie: MovieAdmin = {
  id: '22222222-2222-4222-8222-222222222222',
  tmdbId: null,
  title: 'Draft Movie',
  slug: 'draft-movie',
  originalTitle: null,
  synopsis: 'Initial synopsis',
  durationMinutes: null,
  releaseDate: null,
  ageRating: null,
  posterUrl: null,
  backdropUrl: null,
  trailerUrl: null,
  genres: ['Drama'],
  directorNames: ['Director A'],
  castNames: ['Actor A'],
  isFeatured: false,
  status: MovieAdminStatus.draft,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

const publishedMovie: MovieAdmin = {
  ...draftMovie,
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Published Hit',
  slug: 'published-hit',
  durationMinutes: 120,
  releaseDate: '2026-12-01',
  ageRating: 'T13',
  posterUrl: 'https://cdn.example.com/poster.jpg',
  status: MovieAdminStatus.published,
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function renderForm(props: Parameters<typeof MovieForm>[0] = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: '*', element: <MovieForm {...props} /> }], {
    initialEntries: [props.movie ? `/admin/movies/${props.movie.id}` : '/admin/movies/new'],
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, router };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MovieForm', () => {
  it('creates a minimal draft without publish-only fields and auto-generates slug', async () => {
    const onCreated = vi.fn();
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Promise.resolve(
        jsonResponse(
          {
            success: true,
            data: { ...draftMovie, title: body.title, slug: body.slug, genres: body.genres },
          },
          201,
        ),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderForm({ onCreated });

    fireEvent.change(screen.getByLabelText(/^Title/i), { target: { value: 'Solar Flare' } });
    expect(screen.getByLabelText(/^Slug/i)).toHaveValue('solar-flare');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Sci-Fi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(sent).toEqual({
      title: 'Solar Flare',
      slug: 'solar-flare',
      genres: ['Sci-Fi'],
      directorNames: [],
      castNames: [],
      isFeatured: false,
    });
  });

  it('shows inline error on duplicate tmdbId (MOVIE.TMDB_TAKEN) and keeps user input', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            success: false,
            code: 'MOVIE.TMDB_TAKEN',
            message: 'This TMDB movie already exists',
            errors: [{ field: 'tmdbId', message: 'This TMDB movie already exists' }],
          },
          409,
        ),
      ),
    );

    renderForm();

    fireEvent.change(screen.getByLabelText(/^Title/i), { target: { value: 'Duplicate TMDB' } });
    fireEvent.change(screen.getByLabelText(/^TMDB ID/i), { target: { value: '157336' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));

    expect(
      await screen.findByText('A movie with this TMDB ID already exists.'),
    ).toBeInTheDocument();
    // Inputs stay intact so the admin can adjust without retyping.
    expect(screen.getByLabelText(/^Title/i)).toHaveValue('Duplicate TMDB');
    expect(screen.getByLabelText(/^TMDB ID/i)).toHaveValue('157336');
  });

  it('edits and saves only changed fields via PATCH', async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Promise.resolve(
        jsonResponse({
          success: true,
          data: { ...draftMovie, ...body },
        }),
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    renderForm({ movie: draftMovie });

    const saveBtn = screen.getByRole('button', { name: 'Save changes' });
    expect(saveBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/^Duration/i), { target: { value: '128' } });
    fireEvent.click(screen.getByRole('button', { name: 'T13' }));
    expect(saveBtn).toBeEnabled();

    fireEvent.click(saveBtn);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      durationMinutes: 128,
      ageRating: 'T13',
    });
    expect(toastMock.success).toHaveBeenCalledWith('Movie saved');
  });

  it('marks missing fields and links to versions when publish returns MOVIE.INCOMPLETE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            success: false,
            code: 'MOVIE.INCOMPLETE',
            message: 'Missing required publish fields',
            errors: [
              { field: 'durationMinutes', message: 'Missing' },
              { field: 'releaseDate', message: 'Missing' },
              { field: 'ageRating', message: 'Missing' },
              { field: 'posterUrl', message: 'Missing' },
              { field: 'versions', message: 'Missing' },
            ],
          },
          422,
        ),
      ),
    );

    renderForm({ movie: draftMovie });

    fireEvent.click(screen.getByRole('button', { name: 'Publish movie' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Publish' }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/This movie cannot be published yet/i)).toBeInTheDocument();
    expect(within(alert).getByText('Duration (minutes)')).toBeInTheDocument();
    expect(within(alert).getByText('At least one active movie version')).toBeInTheDocument();
    expect(within(alert).getByRole('link', { name: /Open movie versions/i })).toHaveAttribute(
      'href',
      `/admin/movies/${draftMovie.id}/versions`,
    );
  });

  it('rejects archiving a published movie with active screenings (MOVIE.SCHEDULED)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            success: false,
            code: 'MOVIE.SCHEDULED',
            message: 'Cancel or finish screenings first',
          },
          409,
        ),
      ),
    );

    renderForm({ movie: publishedMovie });

    fireEvent.click(screen.getByRole('button', { name: 'Archive movie' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Archive' }));

    expect(
      await screen.findByText(/Cannot archive this movie while running or upcoming screenings/i),
    ).toBeInTheDocument();
  });

  it('TMDB prefill does not write to DB and cancelling overwrite preserves current form values', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const tmdbClient: TmdbImportClient = {
      search: vi.fn().mockResolvedValue({
        data: [
          {
            tmdbId: 438631,
            title: 'Dune',
            originalTitle: 'Dune',
            releaseDate: '2021-10-22',
            posterUrl: null,
          },
        ],
        meta: { page: 1, totalPages: 1, total: 1 },
      }),
      getDetail: vi.fn().mockResolvedValue({
        tmdbId: 438631,
        title: 'Dune',
        originalTitle: 'Dune: Part One',
        synopsis: 'Paul Atreides journeys to Arrakis.',
        durationMinutes: 155,
        releaseDate: '2021-10-22',
        ageRating: 'T13',
        posterUrl: 'https://image.tmdb.org/t/p/w500/dune.jpg',
        genres: ['Sci-Fi', 'UnsupportedGenre', 'Adventure'],
        directorNames: ['Denis Villeneuve'],
        castNames: ['Timothée Chalamet'],
      }),
    };

    renderForm({ tmdbClient });

    // Admin has already typed local form values.
    fireEvent.change(screen.getByLabelText(/^Title/i), { target: { value: 'Manual Draft' } });
    fireEvent.change(screen.getByLabelText(/^Synopsis/i), {
      target: { value: 'Keep my handwritten synopsis' },
    });

    // Open TMDB dialog, search and preview.
    fireEvent.click(screen.getByRole('button', { name: 'Prefill from TMDB' }));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    expect(await screen.findByText('Paul Atreides journeys to Arrakis.')).toBeInTheDocument();

    // Selecting "Use this movie" asks confirmation before overwriting existing fields.
    fireEvent.click(screen.getByRole('button', { name: 'Use this movie' }));
    expect(await screen.findByText('Overwrite current form fields?')).toBeInTheDocument();

    // Cancel overwrite → form remains completely untouched and zero movie DB calls were made.
    fireEvent.click(screen.getByRole('button', { name: 'Keep current values' }));
    expect(screen.getByLabelText(/^Title/i)).toHaveValue('Manual Draft');
    expect(screen.getByLabelText(/^Synopsis/i)).toHaveValue('Keep my handwritten synopsis');
    expect(fetchMock).not.toHaveBeenCalled();

    // Now confirm overwrite → fills supported fields & tmdbId, still WITHOUT writing to DB!
    fireEvent.click(screen.getByRole('button', { name: 'Use this movie' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Overwrite form' }));

    await waitFor(() => expect(screen.getByLabelText(/^Title/i)).toHaveValue('Dune'));
    expect(screen.getByLabelText(/^Slug/i)).toHaveValue('dune');
    expect(screen.getByLabelText(/^TMDB ID/i)).toHaveValue('438631');
    expect(screen.getByLabelText(/^Duration/i)).toHaveValue('155');
    expect(screen.getByRole('checkbox', { name: 'Sci-Fi' })).toHaveAttribute(
      'data-state',
      'checked',
    );
    expect(screen.getByRole('checkbox', { name: 'Adventure' })).toHaveAttribute(
      'data-state',
      'checked',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renders read-only mode without write controls for non-admin staff', () => {
    renderForm({ movie: publishedMovie, readOnly: true });

    expect(screen.getByLabelText(/^Title/i)).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive movie' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Prefill from TMDB' })).not.toBeInTheDocument();
  });

  it('shows labels and schema errors in Vietnamese', async () => {
    await i18n.changeLanguage('vi');
    renderForm();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));
    expect(await screen.findByText('Vui lòng nhập tên phim')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Tên phim/)).toHaveAttribute('aria-invalid', 'true');
  });
});
