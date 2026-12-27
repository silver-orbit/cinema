import { fireEvent, screen, within } from '@testing-library/react';
import { Route, Routes, useParams } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MovieCard } from '@/api/generated/model';
import { Home } from '@/features/public/home';
import { setAppLanguage } from '@/i18n';
import { renderWithProviders } from '../render';

function makeMovie(
  overrides: Partial<MovieCard> & { id: string; slug: string; title: string },
): MovieCard {
  return {
    synopsis: `Synopsis for ${overrides.title}`,
    posterUrl: `https://cdn.example.com/${overrides.slug}-poster.jpg`,
    backdropUrl: `https://cdn.example.com/${overrides.slug}-backdrop.jpg`,
    ageRating: 'T13',
    durationMinutes: 120,
    releaseDate: '2026-06-15',
    genres: ['Action', 'Sci-Fi'],
    isFeatured: false,
    status: 'now_showing',
    ...overrides,
  };
}

const featuredOne = makeMovie({
  id: 'feat-1',
  slug: 'stellar-odyssey',
  title: 'Stellar Odyssey',
  isFeatured: true,
  status: 'now_showing',
});

const featuredTwo = makeMovie({
  id: 'feat-2',
  slug: 'midnight-heist',
  title: 'Midnight Heist',
  isFeatured: true,
  status: 'now_showing',
});

const nowShowingMovie = makeMovie({
  id: 'now-1',
  slug: 'crimson-horizon',
  title: 'Crimson Horizon',
  status: 'now_showing',
});

const comingSoonMovie = makeMovie({
  id: 'soon-1',
  slug: 'winter-echoes',
  title: 'Winter Echoes',
  status: 'coming_soon',
  releaseDate: '2026-12-25',
});

function pageResponse(data: MovieCard[]) {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: { page: 1, limit: 12, total: data.length, totalPages: 1 },
      message: 'OK',
      timestamp: '2026-06-15T00:00:00Z',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function errorResponse(status = 503, code = 'SERVICE_UNAVAILABLE') {
  return new Response(JSON.stringify({ success: false, code, message: 'Unavailable' }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function MovieDetailProbe() {
  const { slug } = useParams();
  return <h1>Detail: {slug}</h1>;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Home', () => {
  it('loads featured, now showing, and coming soon groups from /catalog/movies and navigates cards by slug', async () => {
    const fetchMock = vi.fn().mockImplementation((input: string) => {
      const url = new URL(input, 'http://localhost');
      if (url.searchParams.get('isFeatured') === 'true') {
        return Promise.resolve(pageResponse([featuredOne, featuredTwo]));
      }
      if (url.searchParams.get('status') === 'now_showing') {
        return Promise.resolve(pageResponse([nowShowingMovie]));
      }
      if (url.searchParams.get('status') === 'coming_soon') {
        return Promise.resolve(pageResponse([comingSoonMovie]));
      }
      return Promise.resolve(pageResponse([]));
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/movies/:slug" element={<MovieDetailProbe />} />
      </Routes>,
      { path: '/' },
    );

    // Hero loads featured movies with eager first backdrop and slug link
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Stellar Odyssey' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buy Tickets' })).toHaveAttribute(
      'href',
      '/movies/stellar-odyssey',
    );
    const heroSection = screen.getByRole('region', { name: 'Featured movies' });
    const firstHeroImg = heroSection.querySelector('img');
    expect(firstHeroImg).toHaveAttribute('loading', 'eager');
    expect(firstHeroImg).toHaveAttribute('width', '1440');
    expect(firstHeroImg).toHaveAttribute('height', '810');

    // Switching thumbnail switches featured movie and lazy-loads subsequent slide
    fireEvent.click(screen.getByRole('button', { name: 'Select Midnight Heist' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Midnight Heist' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buy Tickets' })).toHaveAttribute(
      'href',
      '/movies/midnight-heist',
    );
    // The active slide's backdrop is lazy; slide 0 stays eager for LCP.
    const activeLayer = heroSection.querySelector('[data-slot="hero-backdrop"][data-active]')!;
    expect(activeLayer.querySelector('img')).toHaveAttribute('loading', 'lazy');

    // Movies appear in their respective shelves
    const nowShowingSection = screen
      .getByRole('heading', { name: 'Now Showing' })
      .closest('section')!;
    const comingSoonSection = screen
      .getByRole('heading', { name: 'Coming Soon' })
      .closest('section')!;

    expect(await within(nowShowingSection).findByText('Crimson Horizon')).toBeInTheDocument();
    expect(within(nowShowingSection).queryByText('Winter Echoes')).not.toBeInTheDocument();
    expect(within(nowShowingSection).getByRole('link', { name: 'View all' })).toHaveAttribute(
      'href',
      '/movies?status=now_showing',
    );
    expect(await within(comingSoonSection).findByText('Winter Echoes')).toBeInTheDocument();
    expect(within(comingSoonSection).queryByText('Crimson Horizon')).not.toBeInTheDocument();
    expect(within(comingSoonSection).getByRole('link', { name: 'View all' })).toHaveAttribute(
      'href',
      '/movies?status=coming_soon',
    );

    // Selecting a card opens the matching /movies/:slug route via router
    fireEvent.click(
      within(comingSoonSection).getByRole('link', { name: 'View details for Winter Echoes' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Detail: winter-echoes' }),
    ).toBeInTheDocument();
  });

  it('handles a single featured movie without rendering carousel arrows or thumbnails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        const url = new URL(input, 'http://localhost');
        if (url.searchParams.get('isFeatured') === 'true') {
          return Promise.resolve(pageResponse([featuredOne]));
        }
        return Promise.resolve(pageResponse([]));
      }),
    );

    renderWithProviders(<Home />);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Stellar Odyssey' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Previous featured movie' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next featured movie' })).not.toBeInTheDocument();
    expect(screen.getByText('No movies are currently showing.')).toBeInTheDocument();
    expect(screen.getByText('No upcoming movies are scheduled yet.')).toBeInTheDocument();
  });

  it('keeps other sections usable when featured is missing or fails and allows independent retry', async () => {
    let featuredAttempts = 0;
    let nowShowingAttempts = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        const url = new URL(input, 'http://localhost');
        if (url.searchParams.get('isFeatured') === 'true') {
          featuredAttempts += 1;
          if (featuredAttempts === 1) return Promise.resolve(errorResponse(503));
          return Promise.resolve(pageResponse([]));
        }
        if (url.searchParams.get('status') === 'now_showing') {
          nowShowingAttempts += 1;
          if (nowShowingAttempts === 1) return Promise.resolve(errorResponse(503));
          return Promise.resolve(pageResponse([nowShowingMovie]));
        }
        if (url.searchParams.get('status') === 'coming_soon') {
          return Promise.resolve(pageResponse([comingSoonMovie]));
        }
        return Promise.resolve(pageResponse([]));
      }),
    );

    renderWithProviders(<Home />);

    // Coming Soon loads cleanly even while Hero and Now Showing fail
    const comingSoonSection = screen
      .getByRole('heading', { name: 'Coming Soon' })
      .closest('section')!;
    expect(await within(comingSoonSection).findByText('Winter Echoes')).toBeInTheDocument();

    // Hero shows its own error alert and retry button
    const heroSection = screen.getByRole('region', { name: 'Featured movies' });
    expect(await within(heroSection).findByRole('alert')).toHaveTextContent(
      'The service is temporarily unavailable. Please try again later.',
    );
    fireEvent.click(within(heroSection).getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByText(/No featured movies are available right now/i),
    ).toBeInTheDocument();

    // Now Showing retries independently and recovers
    const nowShowingSection = screen
      .getByRole('heading', { name: 'Now Showing' })
      .closest('section')!;
    expect(within(nowShowingSection).getByRole('alert')).toHaveTextContent(
      'The service is temporarily unavailable. Please try again later.',
    );
    fireEvent.click(within(nowShowingSection).getByRole('button', { name: 'Try again' }));
    expect(await within(nowShowingSection).findByText('Crimson Horizon')).toBeInTheDocument();
  });

  it('shows independent loading skeletons per section while catalog requests are pending', () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>(() => {})));

    renderWithProviders(<Home />);

    expect(screen.getByRole('region', { name: 'Loading featured movies' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(screen.getByRole('heading', { level: 1, name: 'CVA' })).toBeInTheDocument();
    expect(screen.getByLabelText('Loading Now Showing')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByLabelText('Loading Coming Soon')).toHaveAttribute('aria-busy', 'true');
  });
});

it('shows the home page in Vietnamese', async () => {
  await setAppLanguage('vi');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(() => Promise.resolve(pageResponse([featuredOne]))),
  );
  renderWithProviders(<Home />);

  expect(await screen.findByRole('link', { name: 'Mua vé' })).toBeInTheDocument();
  const hero = within(screen.getByRole('region', { name: 'Phim nổi bật' }));
  expect(hero.getByText('Hành động')).toBeInTheDocument();
  expect(hero.getByText('120 phút')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Sắp chiếu' })).toBeInTheDocument();
});
