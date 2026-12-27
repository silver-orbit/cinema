import { fireEvent, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_BASE } from '@/api/client';
import type { MovieDetail } from '@/api/generated/model';
import { PublicMovieDetailPage } from '@/features/movies/public-movie-detail-page';
import { renderWithProviders } from '../../render';

// Fixed "today": 2026-06-15 10:00 Vietnam.
const NOW = new Date('2026-06-15T03:00:00Z');

function makeDetail(overrides: Partial<MovieDetail> = {}): MovieDetail {
  return {
    id: 'm-1',
    slug: 'stellar-odyssey',
    title: 'Stellar Odyssey',
    originalTitle: 'Hành Trình Vì Sao',
    synopsis: 'A voyage beyond the rim.',
    posterUrl: 'https://cdn.example.com/poster.jpg',
    backdropUrl: 'https://cdn.example.com/backdrop.jpg',
    ageRating: 'T13',
    durationMinutes: 126,
    releaseDate: '2026-06-10',
    genres: ['Sci-Fi', 'Adventure'],
    isFeatured: false,
    status: 'now_showing',
    trailerUrl: 'https://www.youtube.com/watch?v=abc123XYZ-_',
    directorNames: ['Jane Director'],
    castNames: ['Actor One', 'Actor Two'],
    formats: [
      {
        id: 'f1',
        dimension: '2D',
        experience: 'STANDARD',
        audioLanguageCode: 'en',
        subtitleLanguageCode: 'vi',
      },
      {
        id: 'f2',
        dimension: '3D',
        experience: 'IMAX',
        audioLanguageCode: 'en',
        subtitleLanguageCode: null,
      },
    ],
    ...overrides,
  };
}

const emptyShowtimes = () =>
  new Response(
    JSON.stringify({
      success: true,
      data: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
      message: 'OK',
      timestamp: '2026-06-15T00:00:00Z',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

function stubDetail(detail: MovieDetail | { error: { status: number; body: object } }) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      if (url.includes('/catalog/movies/')) {
        if ('error' in detail) {
          return Promise.resolve(
            new Response(JSON.stringify(detail.error.body), {
              status: detail.error.status,
              headers: { 'content-type': 'application/json' },
            }),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({ success: true, data: detail, message: 'OK', timestamp: 'x' }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }
      return Promise.resolve(emptyShowtimes());
    }),
  );
  return calls;
}

const renderPage = (slug = 'stellar-odyssey') =>
  renderWithProviders(
    <Routes>
      <Route path="/movies/:slug" element={<PublicMovieDetailPage />} />
    </Routes>,
    { path: `/movies/${slug}` },
  );

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalClipboard) {
    Object.defineProperty(navigator, 'clipboard', originalClipboard);
  } else {
    delete (navigator as { clipboard?: Clipboard }).clipboard;
  }
});

describe('PublicMovieDetailPage', () => {
  it('renders metadata, genres links and formats', async () => {
    stubDetail(makeDetail());
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Stellar Odyssey' })).toBeInTheDocument();
    expect(screen.getByText('Hành Trình Vì Sao')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sci-Fi' })).toHaveAttribute(
      'href',
      '/movies?genre=Sci-Fi',
    );
    expect(screen.getByText('126 min')).toBeInTheDocument();
    expect(screen.getByText('10/06/2026')).toBeInTheDocument();
    expect(screen.getByText('Jane Director')).toBeInTheDocument();
    expect(screen.getByText('Actor One, Actor Two')).toBeInTheDocument();
    expect(
      screen.getByText('2D, STANDARD, English audio, Vietnamese subtitles'),
    ).toBeInTheDocument();
    expect(screen.getByText('3D, IMAX, English audio')).toBeInTheDocument();
    expect(screen.getByText('A voyage beyond the rim.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to movies' })).toHaveAttribute('href', '/movies');
  });

  it('opens the YouTube trailer in a youtube-nocookie embed dialog', async () => {
    stubDetail(makeDetail());
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Watch trailer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Stellar Odyssey trailer' });
    const iframe = dialog.querySelector('iframe')!;
    expect(iframe).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/abc123XYZ-_');
  });

  it('renders a non-YouTube trailer as an external link', async () => {
    stubDetail(makeDetail({ trailerUrl: 'https://vimeo.com/12345' }));
    renderPage();

    const link = await screen.findByRole('link', { name: 'Watch trailer' });
    expect(link).toHaveAttribute('href', 'https://vimeo.com/12345');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('hides the trailer button when there is no trailerUrl', async () => {
    stubDetail(makeDetail({ trailerUrl: null }));
    renderPage();
    await screen.findByRole('heading', { name: 'Stellar Odyssey' });
    expect(screen.queryByRole('button', { name: 'Watch trailer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Watch trailer' })).not.toBeInTheDocument();
  });

  it('404 MOVIE.NOT_FOUND shows the not-found view without a showtimes request', async () => {
    const calls = stubDetail({
      error: {
        status: 404,
        body: { success: false, code: 'MOVIE.NOT_FOUND', message: 'Movie not found' },
      },
    });
    renderPage('missing-slug');

    expect(await screen.findByRole('heading', { name: 'Movie not found' })).toBeInTheDocument();
    expect(calls.some((u) => u.includes('/catalog/showtimes'))).toBe(false);
  });

  it('coming-soon movie starts the selector at its release date', async () => {
    const calls = stubDetail(
      makeDetail({
        status: 'coming_soon',
        releaseDate: '2026-12-25',
        trailerUrl: null,
      }),
    );
    renderPage();

    expect(await screen.findByRole('heading', { name: 'Stellar Odyssey' })).toBeInTheDocument();
    expect(await screen.findByText('No showtimes on this date.')).toBeInTheDocument();
    const showtimeCall = calls.find((u) => u.includes('/catalog/showtimes'))!;
    expect(new URL(showtimeCall, 'http://localhost').searchParams.get('showDate')).toBe(
      '2026-12-25',
    );
    expect(screen.getByRole('button', { name: 'Fri 25/12' })).toBeInTheDocument();
  });

  it('copies the movie share link and confirms success', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const successSpy = vi.spyOn(toast, 'success').mockReturnValue('1');

    stubDetail(makeDetail());
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));

    const expectedOrigin = new URL(API_BASE, window.location.origin).origin;
    expect(writeText).toHaveBeenCalledWith(`${expectedOrigin}/share/movies/stellar-odyssey`);
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument();
    expect(successSpy).toHaveBeenCalledWith('Share link copied.');
  });

  it('shows an error when the clipboard API is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    const errorSpy = vi.spyOn(toast, 'error').mockReturnValue('1');

    stubDetail(makeDetail());
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Clipboard is unavailable. Could not copy the share link.',
    );
    expect(errorSpy).toHaveBeenCalledWith(
      'Clipboard is unavailable. Please copy the link manually.',
    );
  });

  it('shows an error when clipboard writeText rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const errorSpy = vi.spyOn(toast, 'error').mockReturnValue('1');

    stubDetail(makeDetail());
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Clipboard is unavailable. Could not copy the share link.',
    );
    expect(errorSpy).toHaveBeenCalledWith('Could not copy share link. Please try again.');
  });
});
