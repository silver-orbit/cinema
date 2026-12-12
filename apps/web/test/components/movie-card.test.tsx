import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AgeBadge, MovieCard, type AgeRating, type MovieSummary } from '@/components/movie';
import { renderWithProviders } from '../render';

const baseMovie: MovieSummary = {
  id: 'movie-1',
  title:
    'A Very Long Movie Title That Definitely Spans More Than Two Lines Inside A Narrow Cinema Card',
  synopsis: 'Synopsis text',
  genres: ['Action', 'Sci-Fi'],
  ageRating: 'T13',
  status: 'now-showing',
  durationMinutes: 145,
  releaseYear: 2026,
  posterUrl: 'https://example.com/poster.jpg',
  backdropUrl: 'https://example.com/backdrop.jpg',
};

describe('AgeBadge', () => {
  it.each<[AgeRating, string]>([
    ['P', 'bg-age-p/90'],
    ['K', 'bg-age-k/90'],
    ['T13', 'bg-age-t13/95'],
    ['T16', 'bg-age-t16/90'],
    ['T18', 'bg-age-t18/90'],
  ])('renders rating %s with its token color class', (rating, expectedClass) => {
    renderWithProviders(<AgeBadge rating={rating} />);

    expect(screen.getByText(rating)).toHaveClass(expectedClass);
  });
});

describe('MovieCard', () => {
  it('clamps long titles to 2 lines and renders badge, genres, and duration-year metadata', () => {
    renderWithProviders(<MovieCard movie={baseMovie} />);

    const heading = screen.getByRole('heading', { name: baseMovie.title });
    expect(heading).toHaveClass('line-clamp-2');
    expect(screen.getByText('T13')).toHaveClass('bg-age-t13/95');
    expect(screen.getByText('Now Showing')).toBeInTheDocument();
    expect(screen.getByText('Action')).toBeInTheDocument();
    expect(screen.getByText('Sci-Fi')).toBeInTheDocument();
    expect(screen.getByText('145 min · 2026')).toBeInTheDocument();
  });

  it('uses a single link per card so keyboard navigation stops once', () => {
    renderWithProviders(<MovieCard movie={baseMovie} />);

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', `/movies/${baseMovie.id}`);
  });

  it('lazy-loads the poster, shows a skeleton while loading, and falls back on error', () => {
    const { container } = renderWithProviders(<MovieCard movie={baseMovie} />);

    const img = screen.getByAltText(`${baseMovie.title} poster`);
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(container.querySelector('[data-slot="poster-skeleton"]')).toBeInTheDocument();

    fireEvent.error(img);

    expect(screen.getByText('Poster unavailable')).toBeInTheDocument();
    expect(container.querySelector('[data-slot="poster-skeleton"]')).not.toBeInTheDocument();
  });
});
