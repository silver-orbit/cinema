import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useParams } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MovieCard } from '@/api/generated/model';
import { MoviesPage } from '@/features/movies/movies-page';
import { renderWithProviders } from '../../render';

function makeMovie(
  overrides: Partial<MovieCard> & { id: string; slug: string; title: string },
): MovieCard {
  return {
    synopsis: null,
    posterUrl: null,
    backdropUrl: null,
    ageRating: 'T13',
    durationMinutes: 110,
    releaseDate: '2026-06-15',
    genres: ['Sci-Fi'],
    isFeatured: false,
    status: 'now_showing',
    ...overrides,
  };
}

const dune = makeMovie({ id: 'm1', slug: 'dune', title: 'Dune' });
const oppenheimer = makeMovie({
  id: 'm2',
  slug: 'oppenheimer',
  title: 'Oppenheimer',
  genres: ['Drama'],
});

function pageResponse(data: MovieCard[], page = 1, totalPages = 1, total = data.length) {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: {
        page,
        limit: 20,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
      message: 'OK',
      timestamp: '',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function mockApi(
  overrides: {
    onList?: (url: URL) => Response | Promise<Response> | undefined;
  } = {},
) {
  const fetchMock = vi.fn().mockImplementation((input: string) => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname.includes('/catalog/movies/suggest')) {
      return Promise.resolve(
        new Response(JSON.stringify({ success: true, data: [], message: '', timestamp: '' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    const custom = overrides.onList?.(url);
    if (custom) return Promise.resolve(custom);
    return Promise.resolve(pageResponse([dune, oppenheimer]));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const listCalls = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls
    .map(([input]) => new URL(input as string, 'http://localhost'))
    .filter((u) => u.pathname.includes('/catalog/movies') && !u.pathname.includes('suggest'));

function MovieDetailProbe() {
  const { slug } = useParams();
  return <h1>Detail: {slug}</h1>;
}

function renderAt(path: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/movies" element={<MoviesPage />} />
      <Route path="/movies/:slug" element={<MovieDetailProbe />} />
    </Routes>,
    { path },
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('MoviesPage', () => {
  it('applies the initial URL params to the request and controls', async () => {
    const fetchMock = mockApi();
    const { router } = renderAt('/movies?status=coming_soon&genre=Sci-Fi&page=2');

    expect(await screen.findByText('Dune')).toBeInTheDocument();
    const url = listCalls(fetchMock)[0];
    expect(url.searchParams.get('status')).toBe('coming_soon');
    expect(url.searchParams.get('genre')).toBe('Sci-Fi');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('limit')).toBe('20');

    expect(screen.getByRole('button', { name: 'Coming Soon' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByLabelText('Genre')).toHaveTextContent('Sci-Fi');
    expect(router.state.location.search).toContain('status=coming_soon');
  });

  it('changing tab resets the page and keeps the genre', async () => {
    const fetchMock = mockApi();
    const { router } = renderAt('/movies?status=coming_soon&genre=Sci-Fi&page=2');
    await screen.findByText('Dune');

    fireEvent.click(screen.getByRole('button', { name: 'Now Showing' }));

    await waitFor(() => {
      const search = router.state.location.search;
      expect(search).toContain('status=now_showing');
      expect(search).toContain('genre=Sci-Fi');
      expect(search).not.toContain('page=2');
    });
    await waitFor(() => {
      const last = listCalls(fetchMock).at(-1)!;
      expect(last.searchParams.get('status')).toBe('now_showing');
      expect(last.searchParams.get('genre')).toBe('Sci-Fi');
      expect(last.searchParams.get('page')).toBe('1');
    });
  });

  it('removes the genre param when All genres is selected', async () => {
    mockApi();
    const { router } = renderAt('/movies?genre=Sci-Fi');
    await screen.findByText('Dune');

    fireEvent.keyDown(screen.getByLabelText('Genre'), { key: 'ArrowDown' });
    fireEvent.click(await screen.findByRole('option', { name: 'All genres' }));

    await waitFor(() => expect(router.state.location.search).not.toContain('genre'));
  });

  it('restores filter state on Back', async () => {
    mockApi();
    const { router } = renderAt('/movies?status=now_showing');
    await screen.findByText('Dune');

    fireEvent.click(screen.getByRole('button', { name: 'Coming Soon' }));
    await waitFor(() => expect(router.state.location.search).toContain('coming_soon'));

    act(() => {
      router.navigate(-1);
    });
    await waitFor(() => expect(router.state.location.search).toContain('now_showing'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Now Showing' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
  });

  it('submitting the search writes q and resets the page', async () => {
    const fetchMock = mockApi();
    const { router } = renderAt('/movies?page=2');
    await screen.findByText('Dune');

    fireEvent.change(screen.getByRole('combobox', { name: 'Search movies' }), {
      target: { value: 'dune' },
    });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search movies' }), {
      key: 'Enter',
    });

    await waitFor(() => {
      const search = router.state.location.search;
      expect(search).toContain('q=dune');
      expect(search).not.toContain('page=2');
    });
    await waitFor(() => {
      const last = listCalls(fetchMock).at(-1)!;
      expect(last.searchParams.get('q')).toBe('dune');
      expect(last.searchParams.get('page')).toBe('1');
    });
  });

  it('shows a retryable error alert and recovers on Try again', async () => {
    let failing = true;
    const fetchMock = mockApi({
      onList: () =>
        failing
          ? new Response(JSON.stringify({ success: false, message: 'down' }), {
              status: 503,
              headers: { 'content-type': 'application/json' },
            })
          : pageResponse([dune]),
    });
    renderAt('/movies');

    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();

    failing = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Dune')).toBeInTheDocument();
    expect(listCalls(fetchMock).length).toBeGreaterThanOrEqual(2);
  });

  it('offers Clear filters on an empty filtered result', async () => {
    mockApi({ onList: () => pageResponse([]) });
    const { router } = renderAt('/movies?status=coming_soon&genre=Horror');
    await screen.findByText('No movies match your filters.');

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/movies');
      expect(router.state.location.search).toBe('');
    });
  });

  it('replaces an out-of-range page with the last valid one', async () => {
    mockApi({ onList: () => pageResponse([dune], 1, 2, 40) });
    const { router } = renderAt('/movies?page=9');
    await screen.findByText('Dune');

    await waitFor(() => expect(router.state.location.search).toContain('page=2'));
  });

  it('paginates with Previous and Next', async () => {
    const fetchMock = mockApi({ onList: () => pageResponse([dune], 1, 3, 60) });
    const { router } = renderAt('/movies');
    await screen.findByText('Dune');

    const nav = screen.getByRole('navigation', { name: 'Pagination' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(router.state.location.search).toContain('page=2');
      expect(listCalls(fetchMock).at(-1)!.searchParams.get('page')).toBe('2');
    });
  });
});
