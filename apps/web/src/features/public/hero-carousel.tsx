import { ChevronLeftIcon, ChevronRightIcon, ClockIcon, FilmIcon, TicketIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Container } from '@/components/layout/container';
import { GenreTag, MOVIE_STATUS_LABELS, MoviePoster, type MovieSummary } from '@/components/movie';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { parseReleaseYear } from '@/lib/format';

export const HERO_MIN_HEIGHT_CLASS = 'min-h-[500px] md:min-h-[560px] lg:min-h-[600px]';

type HeroCarouselProps = {
  movies: MovieSummary[];
};

export function HeroCarousel({ movies }: HeroCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);

  if (movies.length === 0) {
    return (
      <section aria-label="Featured movies" className="relative w-full bg-panel">
        <Container
          className={cn(
            'flex flex-col items-start justify-end pt-24 pb-10 md:pt-32 md:pb-12 lg:pt-48 lg:pb-16',
            HERO_MIN_HEIGHT_CLASS,
          )}
        >
          <h1 className="text-3xl font-extrabold text-foreground">CTS Cinema</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            No featured movies are available right now. Check back soon for upcoming releases.
          </p>
        </Container>
      </section>
    );
  }

  const safeIndex = activeIndex < movies.length ? activeIndex : 0;
  const active = movies[safeIndex];
  const canNavigate = movies.length > 1;
  const releaseYear = parseReleaseYear(active.releaseDate);

  const goPrev = () => setActiveIndex((i) => (i - 1 + movies.length) % movies.length);
  const goNext = () => setActiveIndex((i) => (i + 1) % movies.length);

  return (
    <section aria-label="Featured movies" className="relative w-full overflow-hidden bg-panel">
      {/* Full-bleed backdrop; first slide loads eagerly for LCP, later slides load lazily. */}
      <div className="pointer-events-none absolute inset-0 opacity-75">
        <MoviePoster
          src={active.backdropUrl ?? active.posterUrl}
          alt=""
          width={1440}
          height={810}
          decorative
          loading={safeIndex === 0 ? 'eager' : 'lazy'}
          fetchPriority={safeIndex === 0 ? 'high' : undefined}
        />
      </div>

      {/* Dual gradient overlay matching the Figma hero so text stays readable on every screen. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-linear-to-t from-background via-background/45 to-black/15"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-linear-to-r from-background/90 via-background/45 to-transparent"
      />

      <Container
        className={cn(
          'relative flex flex-col justify-end pt-24 pb-10 md:pt-32 md:pb-12 lg:pt-48 lg:pb-16',
          HERO_MIN_HEIGHT_CLASS,
        )}
      >
        <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between xl:gap-12">
          {/* Movie details — always visible on 360, 768, and 1280+ */}
          <div className="flex max-w-[672px] min-w-0 flex-col items-start gap-3.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/15 px-3 py-1 text-xs leading-4 font-semibold text-primary">
              <FilmIcon className="size-3.5 shrink-0" aria-hidden="true" />
              Featured
            </span>

            <h1 className="text-2xl leading-tight font-extrabold tracking-tight text-foreground sm:text-4xl lg:text-5xl lg:leading-none lg:tracking-[-1.2px]">
              {active.title}
            </h1>

            {active.genres.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {active.genres.map((genre) => (
                  <GenreTag key={genre} variant="hero">
                    {genre}
                  </GenreTag>
                ))}
              </div>
            )}

            {active.synopsis && (
              <p className="line-clamp-3 text-sm leading-6 text-body-foreground sm:text-base">
                {active.synopsis}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-4 text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <ClockIcon className="size-3.5 shrink-0" aria-hidden="true" />
                {MOVIE_STATUS_LABELS[active.status]}
              </span>
              {active.durationMinutes != null && active.durationMinutes > 0 && (
                <span>{active.durationMinutes} min</span>
              )}
              {active.ageRating && <span>Rated {active.ageRating}</span>}
              {releaseYear != null && <span>{releaseYear}</span>}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2 sm:gap-4">
              <Button asChild size="lg" className="h-11 px-6 sm:h-13 sm:px-8">
                <Link to={`/movies/${active.slug}`}>
                  <TicketIcon className="size-5" aria-hidden="true" />
                  Buy Tickets
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg" className="h-11 px-5 sm:h-13 sm:px-8">
                <Link to="/movies">View All Movies</Link>
              </Button>
            </div>
          </div>

          {/* Thumbnail navigation */}
          {canNavigate && (
            <div
              role="region"
              aria-label="Featured movie selector"
              className="flex max-w-full min-w-0 items-center gap-2.5"
            >
              <button
                type="button"
                aria-label="Previous featured movie"
                onClick={goPrev}
                className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/45 text-foreground backdrop-blur-md transition-colors hover:bg-black/70"
              >
                <ChevronLeftIcon className="size-4" aria-hidden="true" />
              </button>

              <div className="scrollbar-none flex min-w-0 items-center gap-2 overflow-x-auto p-1 xl:max-w-[424px]">
                {movies.map((movie, index) => {
                  const isActive = index === safeIndex;
                  return (
                    <button
                      key={movie.id}
                      type="button"
                      aria-label={`Select ${movie.title}`}
                      aria-pressed={isActive}
                      onClick={() => setActiveIndex(index)}
                      className={cn(
                        'relative h-11 w-20 shrink-0 overflow-hidden rounded-md border bg-surface transition-all sm:h-[52px] sm:w-24',
                        isActive
                          ? 'scale-[1.03] border-primary opacity-100 ring-2 ring-primary'
                          : 'border-white/25 opacity-60 hover:opacity-90',
                      )}
                    >
                      <MoviePoster
                        src={movie.backdropUrl ?? movie.posterUrl}
                        alt=""
                        width={96}
                        height={52}
                        decorative
                        loading="lazy"
                      />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label="Next featured movie"
                onClick={goNext}
                className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/45 text-foreground backdrop-blur-md transition-colors hover:bg-black/70"
              >
                <ChevronRightIcon className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </Container>
    </section>
  );
}
