import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MovieSummary } from '@/components/movie';
import { HeroCarousel } from '@/features/public/hero-carousel';

function makeMovie(
  overrides: Partial<MovieSummary> & { id: string; slug: string; title: string },
): MovieSummary {
  return {
    synopsis: `Synopsis for ${overrides.title}`,
    posterUrl: `https://cdn.example.com/${overrides.slug}-poster.jpg`,
    backdropUrl: `https://cdn.example.com/${overrides.slug}-backdrop.jpg`,
    ageRating: 'T13',
    durationMinutes: 120,
    releaseDate: '2026-06-15',
    genres: ['Action'],
    isFeatured: true,
    status: 'now_showing',
    ...overrides,
  } as MovieSummary;
}

const movies = [
  makeMovie({ id: 'm1', slug: 'slide-one', title: 'Slide One' }),
  makeMovie({ id: 'm2', slug: 'slide-two', title: 'Slide Two' }),
  makeMovie({ id: 'm3', slug: 'slide-three', title: 'Slide Three' }),
];

function renderCarousel(list: MovieSummary[] = movies) {
  const router = createMemoryRouter([{ path: '/', element: <HeroCarousel movies={list} /> }], {
    initialEntries: ['/'],
  });
  render(<RouterProvider router={router} />);
}

function heroSection() {
  return screen.getByRole('region', { name: 'Featured movies' });
}

function activeHeading() {
  return screen.getByRole('heading', { level: 1 }).textContent;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as { matchMedia?: unknown }).matchMedia;
});

describe('HeroCarousel autoplay', () => {
  it('advances to the next slide every 7 seconds', () => {
    renderCarousel();
    expect(activeHeading()).toBe('Slide One');

    act(() => vi.advanceTimersByTime(7_000));
    expect(activeHeading()).toBe('Slide Two');

    act(() => vi.advanceTimersByTime(7_000));
    expect(activeHeading()).toBe('Slide Three');
    act(() => vi.advanceTimersByTime(7_000));
    expect(activeHeading()).toBe('Slide One');
  });

  it('does not autoplay with a single slide', () => {
    renderCarousel([movies[0]]);
    act(() => vi.advanceTimersByTime(60_000));
    expect(activeHeading()).toBe('Slide One');
  });

  it('pauses while the tab is hidden and resumes when visible', () => {
    const hiddenSpy = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    renderCarousel();

    hiddenSpy.mockReturnValue(true);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    act(() => vi.advanceTimersByTime(45_000));
    expect(activeHeading()).toBe('Slide One');

    hiddenSpy.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    act(() => vi.advanceTimersByTime(7_000));
    expect(activeHeading()).toBe('Slide Two');
  });

  it('does not autoplay under prefers-reduced-motion', () => {
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }) as never;
    renderCarousel();
    act(() => vi.advanceTimersByTime(60_000));
    expect(activeHeading()).toBe('Slide One');
  });

  it('stops advancing while user-paused and resumes on play', () => {
    renderCarousel();
    fireEvent.click(screen.getByRole('button', { name: 'Pause slideshow' }));

    act(() => vi.advanceTimersByTime(45_000));
    expect(activeHeading()).toBe('Slide One');

    fireEvent.click(screen.getByRole('button', { name: 'Play slideshow' }));
    act(() => vi.advanceTimersByTime(7_000));
    expect(activeHeading()).toBe('Slide Two');
  });

  it('stops advancing while focus is inside and resumes when it leaves', () => {
    renderCarousel();
    const hero = heroSection();
    fireEvent.focusIn(screen.getByRole('link', { name: 'Buy Tickets' }));

    act(() => vi.advanceTimersByTime(45_000));
    expect(activeHeading()).toBe('Slide One');

    fireEvent.focusOut(hero.querySelector('a')!, { relatedTarget: document.body });
    act(() => vi.advanceTimersByTime(7_000));
    expect(activeHeading()).toBe('Slide Two');
  });

  it('stays paused when focus moves between two controls inside', () => {
    renderCarousel();
    const prev = screen.getByRole('button', { name: 'Previous featured movie' });
    const next = screen.getByRole('button', { name: 'Next featured movie' });
    fireEvent.focusIn(prev);
    fireEvent.focusOut(prev, { relatedTarget: next });

    act(() => vi.advanceTimersByTime(45_000));
    expect(activeHeading()).toBe('Slide One');
  });

  it('stops advancing when hovering controls and resumes when the pointer leaves', () => {
    renderCarousel();
    const controls = screen.getByRole('region', { name: 'Featured movie selector' });
    fireEvent.mouseEnter(controls);

    act(() => vi.advanceTimersByTime(21_000));
    expect(activeHeading()).toBe('Slide One');

    fireEvent.mouseLeave(controls);
    act(() => vi.advanceTimersByTime(7_000));
    expect(activeHeading()).toBe('Slide Two');
  });

  it('keeps advancing when the pointer sits on the hero backdrop', () => {
    renderCarousel();
    fireEvent.mouseEnter(heroSection());

    act(() => vi.advanceTimersByTime(7_000));
    expect(activeHeading()).toBe('Slide Two');
  });

  it('hides the pause control with a single slide', () => {
    renderCarousel([movies[0]]);
    expect(screen.queryByRole('button', { name: 'Pause slideshow' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play slideshow' })).not.toBeInTheDocument();
  });

  it('resets the autoplay timer after manual navigation', () => {
    renderCarousel();
    act(() => vi.advanceTimersByTime(4_000));
    fireEvent.click(screen.getByRole('button', { name: 'Next featured movie' }));
    expect(activeHeading()).toBe('Slide Two');

    // The interval restarted at the click: 4s later we are still on slide two.
    act(() => vi.advanceTimersByTime(4_000));
    expect(activeHeading()).toBe('Slide Two');
    act(() => vi.advanceTimersByTime(3_000));
    expect(activeHeading()).toBe('Slide Three');
  });
});

describe('HeroCarousel backdrop layers', () => {
  it('renders one layer per slide with exactly one active', () => {
    renderCarousel();
    const layers = heroSection().querySelectorAll('[data-slot="hero-backdrop"]');
    expect(layers).toHaveLength(3);
    expect(heroSection().querySelectorAll('[data-slot="hero-backdrop"][data-active]')).toHaveLength(
      1,
    );
    const inactive = [...layers].filter((l) => !l.hasAttribute('data-active'));
    expect(inactive).toHaveLength(2);
    for (const layer of inactive) expect(layer.className).toContain('opacity-0');
  });

  it('falls back to the poster when the backdrop fails, then to the placeholder', () => {
    renderCarousel();
    const activeLayer = heroSection().querySelector('[data-slot="hero-backdrop"][data-active]')!;
    const img = activeLayer.querySelector('img')!;
    expect(img.getAttribute('src')).toBe(movies[0].backdropUrl);

    fireEvent.error(img);
    const posterImg = activeLayer.querySelector('img')!;
    expect(posterImg.getAttribute('src')).toBe(movies[0].posterUrl);

    fireEvent.error(posterImg);
    expect(activeLayer.querySelector('img')).toBeNull();
  });
});

describe('HeroCarousel thumbnail strip', () => {
  it('scrolls the strip element only, never the page', () => {
    renderCarousel();
    const strip = heroSection().querySelector('.overflow-x-auto') as HTMLElement;
    const stripScrollTo = vi.fn();
    strip.scrollTo = stripScrollTo;
    const windowScrollTo = vi.fn();
    window.scrollTo = windowScrollTo as never;

    fireEvent.click(screen.getByRole('button', { name: 'Select Slide Two' }));
    expect(stripScrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: expect.stringMatching(/auto|smooth/) }),
    );
    expect(windowScrollTo).not.toHaveBeenCalled();
  });
});
