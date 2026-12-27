import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  FilmIcon,
  PauseIcon,
  PlayIcon,
  TicketIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Container } from '@/components/layout/container';
import { GenreTag, MOVIE_STATUS_LABELS, MoviePoster, type MovieSummary } from '@/components/movie';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { parseReleaseYear } from '@/lib/format';

export const HERO_MIN_HEIGHT_CLASS = 'min-h-[720px] sm:min-h-[660px] lg:min-h-[640px]';

const HERO_AUTOPLAY_MS = 7_000;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Backdrop first, then poster; URLs that already failed are skipped. */
function resolveSlideImageUrl(movie: MovieSummary, failed: ReadonlySet<string>) {
  for (const url of [movie.backdropUrl, movie.posterUrl]) {
    if (url && !failed.has(url)) return url;
  }
  return null;
}

type HeroCarouselProps = {
  movies: MovieSummary[];
};

export function HeroCarousel({ movies }: HeroCarouselProps) {
  const { t } = useTranslation(['public', 'common']);
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [autoplayResetKey, setAutoplayResetKey] = useState(0);
  const [isUserPaused, setIsUserPaused] = useState(false);
  const [isFocusInside, setIsFocusInside] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isTabVisible, setIsTabVisible] = useState(() =>
    typeof document === 'undefined' ? true : !document.hidden,
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia(REDUCED_MOTION_QUERY).matches,
  );
  const thumbStripRef = useRef<HTMLDivElement>(null);
  const thumbRefs = useRef(new Map<string, HTMLButtonElement>());

  const safeIndex = activeIndex < movies.length ? activeIndex : 0;
  const canNavigate = movies.length > 1;

  useEffect(() => {
    const onChange = () => setIsTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia(REDUCED_MOTION_QUERY);
    const onChange = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  // APG: autoplay also stops on user pause, focus inside, and control hover; dep changes restart the 7s timer.
  const isAutoplaying =
    canNavigate &&
    isTabVisible &&
    !prefersReducedMotion &&
    !isUserPaused &&
    !isFocusInside &&
    !isHovered;
  useEffect(() => {
    if (!isAutoplaying) return undefined;
    const id = window.setInterval(
      () => setActiveIndex((i) => (i + 1) % movies.length),
      HERO_AUTOPLAY_MS,
    );
    return () => window.clearInterval(id);
  }, [isAutoplaying, movies.length, autoplayResetKey]);

  // Keep the active thumbnail inside the strip's viewport; scrollTo on the strip only, never the page.
  useEffect(() => {
    const strip = thumbStripRef.current;
    const activeEl = movies[safeIndex] && thumbRefs.current.get(movies[safeIndex].id);
    if (!strip || !activeEl || !canNavigate) return;

    const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';
    if (safeIndex === 0) {
      if (strip.scrollLeft > 0) strip.scrollTo({ left: 0, behavior });
      return;
    }
    if (safeIndex === movies.length - 1) {
      if (strip.scrollLeft < maxScroll) strip.scrollTo({ left: maxScroll, behavior });
      return;
    }

    const EDGE_BUFFER_PX = 8;
    const stripRect = strip.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    const itemLeft = activeRect.left - stripRect.left + strip.scrollLeft;
    const itemRight = itemLeft + activeRect.width;
    if (
      itemLeft - EDGE_BUFFER_PX < strip.scrollLeft ||
      itemRight + EDGE_BUFFER_PX > strip.scrollLeft + strip.clientWidth
    ) {
      const targetLeft = Math.min(
        maxScroll,
        Math.max(0, itemLeft - Math.round((strip.clientWidth - activeRect.width) / 2)),
      );
      strip.scrollTo({ left: targetLeft, behavior });
    }
  }, [movies, safeIndex, canNavigate, prefersReducedMotion]);

  const goTo = (index: number) => {
    setActiveIndex(index);
    setAutoplayResetKey((k) => k + 1);
  };
  const goPrev = () => goTo((safeIndex - 1 + movies.length) % movies.length);
  const goNext = () => goTo((safeIndex + 1) % movies.length);
  const markFailed = (url: string | null) => {
    if (url) setFailedUrls((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  };

  if (movies.length === 0) {
    return (
      <section aria-label={t('Featured movies')} className="relative w-full bg-panel">
        <Container
          className={cn(
            'flex flex-col items-start justify-end pt-24 pb-10 md:pt-32 md:pb-12 lg:pt-48 lg:pb-16',
            HERO_MIN_HEIGHT_CLASS,
          )}
        >
          <h1 className="text-3xl font-extrabold text-foreground">CVA</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t(
              'No featured movies are available right now. Check back soon for upcoming releases.',
            )}
          </p>
        </Container>
      </section>
    );
  }

  const active = movies[safeIndex];
  const releaseYear = parseReleaseYear(active.releaseDate);

  return (
    <section
      aria-label={t('Featured movies')}
      className="relative w-full overflow-hidden bg-panel"
      onFocus={() => setIsFocusInside(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsFocusInside(false);
        }
      }}
    >
      {/* One backdrop layer per slide so switching slides cross-fades; the first loads eagerly for LCP. */}
      {movies.map((movie, index) => {
        const slideUrl = resolveSlideImageUrl(movie, failedUrls);
        return (
          <div
            key={movie.id}
            data-slot="hero-backdrop"
            data-active={index === safeIndex || undefined}
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-0 transition-opacity duration-700 ease-in-out motion-reduce:transition-none',
              index === safeIndex ? 'opacity-75' : 'opacity-0',
            )}
          >
            <MoviePoster
              src={slideUrl}
              alt=""
              width={1440}
              height={810}
              decorative
              onError={() => markFailed(slideUrl)}
              loading={index === 0 ? 'eager' : 'lazy'}
              fetchPriority={index === 0 ? 'high' : undefined}
              imgClassName="scale-[1.02] object-[50%_20%]"
            />
          </div>
        );
      })}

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
          {/* Movie details, always visible on 360, 768, and 1280+ */}
          <div className="flex max-w-[672px] min-w-0 flex-col items-start gap-3.5">
            <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/15 px-3 py-1 text-xs leading-4 font-semibold text-primary">
              <FilmIcon className="size-3.5 shrink-0" aria-hidden="true" />
              {t('Featured')}
            </span>

            <h1 className="text-2xl leading-tight font-extrabold tracking-tight text-foreground sm:text-4xl lg:text-5xl lg:leading-none lg:tracking-[-1.2px]">
              {active.title}
            </h1>

            {active.genres.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {active.genres.map((genre) => (
                  <GenreTag key={genre} variant="hero">
                    {/* i18n-dynamic */}
                    {t(genre)}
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
                {/* i18n-dynamic */}
                {t(MOVIE_STATUS_LABELS[active.status])}
              </span>
              {active.durationMinutes != null && active.durationMinutes > 0 && (
                <span>{t('{{minutes}} min', { minutes: active.durationMinutes })}</span>
              )}
              {active.ageRating && (
                <span>{t('Rated {{rating}}', { rating: active.ageRating })}</span>
              )}
              {releaseYear != null && <span>{releaseYear}</span>}
            </div>

            <div
              className="flex flex-wrap items-center gap-3 pt-2 sm:gap-4"
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
            >
              <Button asChild size="lg" className="h-11 px-6 sm:h-13 sm:px-8">
                <Link to={`/movies/${active.slug}`}>
                  <TicketIcon className="size-5" aria-hidden="true" />
                  {t('Buy Tickets')}
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg" className="h-11 px-5 sm:h-13 sm:px-8">
                <Link to="/movies">{t('View All Movies')}</Link>
              </Button>
            </div>
          </div>

          {/* Thumbnail navigation */}
          {canNavigate && (
            <div
              role="region"
              aria-label={t('Featured movie selector')}
              className="flex max-w-full min-w-0 items-center gap-2.5"
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
            >
              <button
                type="button"
                aria-label={t('Previous featured movie')}
                onClick={goPrev}
                className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/45 text-foreground backdrop-blur-md transition-colors hover:bg-black/70"
              >
                <ChevronLeftIcon className="size-4" aria-hidden="true" />
              </button>

              <div
                ref={thumbStripRef}
                className="scrollbar-none flex min-w-0 items-center gap-2 overflow-x-auto p-1 xl:max-w-[424px]"
              >
                {movies.map((movie, index) => {
                  const isActive = index === safeIndex;
                  const thumbUrl = resolveSlideImageUrl(movie, failedUrls);
                  return (
                    <button
                      key={movie.id}
                      type="button"
                      ref={(el) => {
                        if (el) thumbRefs.current.set(movie.id, el);
                        else thumbRefs.current.delete(movie.id);
                      }}
                      aria-label={t('Select {{title}}', { title: movie.title })}
                      aria-pressed={isActive}
                      onClick={() => goTo(index)}
                      className={cn(
                        'relative h-11 w-20 shrink-0 overflow-hidden rounded-md border bg-surface transition-all sm:h-[52px] sm:w-24',
                        isActive
                          ? 'scale-[1.03] border-primary opacity-100 ring-2 ring-primary'
                          : 'border-white/25 opacity-60 hover:opacity-90',
                      )}
                    >
                      <MoviePoster
                        src={thumbUrl}
                        alt=""
                        width={96}
                        height={52}
                        decorative
                        loading="lazy"
                        onError={() => markFailed(thumbUrl)}
                      />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label={t('Next featured movie')}
                onClick={goNext}
                className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/45 text-foreground backdrop-blur-md transition-colors hover:bg-black/70"
              >
                <ChevronRightIcon className="size-4" aria-hidden="true" />
              </button>

              {!prefersReducedMotion && (
                <button
                  type="button"
                  aria-label={isUserPaused ? t('Play slideshow') : t('Pause slideshow')}
                  onClick={() => setIsUserPaused((paused) => !paused)}
                  className="flex size-9 shrink-0 items-center justify-center rounded-full border border-white/25 bg-black/45 text-foreground backdrop-blur-md transition-colors hover:bg-black/70"
                >
                  {isUserPaused ? (
                    <PlayIcon className="size-4" aria-hidden="true" />
                  ) : (
                    <PauseIcon className="size-4" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </Container>
    </section>
  );
}
