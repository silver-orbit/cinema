import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Home } from '@/features/public/home';
import { featuredMovies } from '@/features/public/home.mock';
import { renderWithProviders } from '../render';

describe('Home', () => {
  it('loads the first hero backdrop eagerly and switches featured movies via thumbnails', () => {
    const { container } = renderWithProviders(<Home />);

    const first = featuredMovies[0];
    const second = featuredMovies[1];

    expect(screen.getByRole('heading', { level: 1, name: first.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buy Tickets' })).toHaveAttribute(
      'href',
      `/movies/${first.id}`,
    );

    const heroSection = screen.getByRole('region', { name: 'Featured movies' });
    const heroBackdrop = heroSection.querySelector('img');
    expect(heroBackdrop).toHaveAttribute('loading', 'eager');

    fireEvent.click(screen.getByRole('button', { name: `Select ${second.title}` }));

    expect(screen.getByRole('heading', { level: 1, name: second.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Buy Tickets' })).toHaveAttribute(
      'href',
      `/movies/${second.id}`,
    );
    expect(container.querySelector('section[aria-label="Featured movies"] img')).toHaveAttribute(
      'loading',
      'lazy',
    );
  });

  it('shows empty state messages instead of blank space when lists have no movies', () => {
    renderWithProviders(<Home featured={[]} nowShowing={[]} comingSoon={[]} />);

    expect(screen.getByText(/No featured movies are available right now/i)).toBeInTheDocument();
    expect(screen.getByText('No movies are currently showing.')).toBeInTheDocument();
    expect(screen.getByText('No upcoming movies are scheduled yet.')).toBeInTheDocument();
  });

  it('hides horizontal scroller buttons when items fit without overflow', () => {
    renderWithProviders(<Home />);

    // In jsdom scrollWidth === clientWidth (0), so both prev and next buttons stay hidden.
    expect(screen.queryByRole('button', { name: /Scroll Now Showing/i })).not.toBeInTheDocument();
  });
});
