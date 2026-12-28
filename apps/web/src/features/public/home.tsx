import { Loader2Icon, OctagonXIcon, RotateCwIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { useListCatalogMovies } from '@/api/generated/endpoints/movies/movies';
import { ListCatalogMoviesStatus } from '@/api/generated/model';
import { Container, headerOffset } from '@/components/layout/container';
import { HorizontalScroller, MovieCard, type MovieSummary } from '@/components/movie';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { HERO_MIN_HEIGHT_CLASS, HeroCarousel } from '@/features/public/hero-carousel';
import { cn } from '@/lib/cn';

const HERO_LIMIT = 6;
const SHELF_LIMIT = 12;
const SKELETON_CARD_COUNT = 6;

function HeroSkeleton() {
  const { t } = useTranslation('public');

  return (
    <section
      aria-label={t('Loading featured movies')}
      aria-busy="true"
      className="relative w-full bg-panel"
    >
      <Container
        className={cn(
          headerOffset,
          'flex flex-col justify-end pb-10 md:pb-12 lg:pb-16',
          HERO_MIN_HEIGHT_CLASS,
        )}
      >
        <h1 className="sr-only">CVA</h1>
        <div className="flex max-w-[672px] flex-col gap-4">
          <Skeleton className="h-6 w-24 rounded-full" />
          <Skeleton className="h-10 w-80 max-w-full sm:h-12" />
          <div className="flex gap-2">
            <Skeleton className="h-6 w-16 rounded-md" />
            <Skeleton className="h-6 w-20 rounded-md" />
          </div>
          <Skeleton className="h-14 w-full" />
          <div className="flex gap-3 pt-2">
            <Skeleton className="h-11 w-36 rounded-lg sm:h-13" />
            <Skeleton className="h-11 w-36 rounded-lg sm:h-13" />
          </div>
        </div>
      </Container>
    </section>
  );
}

type HeroErrorProps = {
  error: unknown;
  isRetrying: boolean;
  onRetry: () => void;
};

function HeroError({ error, isRetrying, onRetry }: HeroErrorProps) {
  const { t } = useTranslation(['public', 'common']);

  return (
    <section aria-label={t('Featured movies')} className="relative w-full bg-panel">
      <Container
        className={cn(
          headerOffset,
          'flex flex-col items-start justify-end pb-10 md:pb-12 lg:pb-16',
          HERO_MIN_HEIGHT_CLASS,
        )}
      >
        <h1 className="text-3xl font-extrabold text-foreground">CVA</h1>
        <div className="mt-4 w-full max-w-xl space-y-3">
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{getErrorMessage(error)}</AlertDescription>
          </Alert>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRetrying}
            aria-busy={isRetrying || undefined}
            onClick={onRetry}
          >
            {isRetrying ? (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCwIcon className="size-4" aria-hidden="true" />
            )}
            {t('Try again')}
          </Button>
        </div>
      </Container>
    </section>
  );
}

function ShelfSkeleton({ title }: { title: string }) {
  const { t } = useTranslation('public');

  return (
    <div
      aria-label={t('Loading {{title}}', { title })}
      aria-busy="true"
      className="scrollbar-none flex gap-4 overflow-hidden pt-2 pb-3 lg:gap-5"
    >
      {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
        <div
          key={index}
          className="w-[172px] shrink-0 overflow-hidden rounded-xl border border-border bg-card sm:w-[208px] lg:w-[240px]"
        >
          <Skeleton className="aspect-2/3 w-full rounded-none" />
          <div className="space-y-2 p-3.5">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
            <Skeleton className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

type MovieShelfProps = {
  id: string;
  title: string;
  subtitle: string;
  viewAllTo: string;
  movies: MovieSummary[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  isRetrying: boolean;
  onRetry: () => void;
  emptyMessage: string;
};

function MovieShelf({
  id,
  title,
  subtitle,
  viewAllTo,
  movies,
  isLoading,
  isError,
  error,
  isRetrying,
  onRetry,
  emptyMessage,
}: MovieShelfProps) {
  const { t } = useTranslation(['public', 'common']);

  return (
    <section aria-labelledby={id} className="space-y-4 lg:space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2
            id={id}
            className="text-xl leading-7 font-bold tracking-[-0.6px] text-foreground sm:text-2xl sm:leading-8"
          >
            {title}
          </h2>
          <p className="text-xs leading-4 text-muted-foreground">{subtitle}</p>
        </div>
        <Link
          to={viewAllTo}
          className="shrink-0 text-xs leading-4 font-semibold text-primary underline-offset-4 hover:underline"
        >
          {t('View all')}
        </Link>
      </div>

      {isLoading ? (
        <ShelfSkeleton title={title} />
      ) : isError ? (
        <div className="space-y-3 rounded-xl border border-border bg-panel p-6">
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{getErrorMessage(error)}</AlertDescription>
          </Alert>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isRetrying}
            aria-busy={isRetrying || undefined}
            onClick={onRetry}
          >
            {isRetrying ? (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCwIcon className="size-4" aria-hidden="true" />
            )}
            {t('Try again')}
          </Button>
        </div>
      ) : movies.length === 0 ? (
        <p className="rounded-xl border border-border bg-panel px-6 py-10 text-center text-sm text-muted-foreground">
          {emptyMessage}
        </p>
      ) : (
        <HorizontalScroller label={title}>
          {movies.map((movie) => (
            <div key={movie.id} className="w-[172px] shrink-0 sm:w-[208px] lg:w-[240px]">
              <MovieCard movie={movie} />
            </div>
          ))}
        </HorizontalScroller>
      )}
    </section>
  );
}

export function Home() {
  const { t } = useTranslation(['public', 'common']);

  const featuredQuery = useListCatalogMovies({
    isFeatured: true,
    page: 1,
    limit: HERO_LIMIT,
  });

  const nowShowingQuery = useListCatalogMovies({
    status: ListCatalogMoviesStatus.now_showing,
    page: 1,
    limit: SHELF_LIMIT,
  });

  const comingSoonQuery = useListCatalogMovies({
    status: ListCatalogMoviesStatus.coming_soon,
    page: 1,
    limit: SHELF_LIMIT,
  });

  return (
    <div className="flex flex-col pb-12 lg:pb-16">
      {featuredQuery.isPending ? (
        <HeroSkeleton />
      ) : featuredQuery.isError ? (
        <HeroError
          error={featuredQuery.error}
          isRetrying={featuredQuery.isFetching}
          onRetry={() => void featuredQuery.refetch()}
        />
      ) : (
        <HeroCarousel movies={featuredQuery.data?.data ?? []} />
      )}

      <Container className="mt-10 space-y-12 lg:mt-12 lg:space-y-14">
        <MovieShelf
          id="now-showing-heading"
          title={t('Now Showing')}
          subtitle={t('Latest screenings in theaters')}
          viewAllTo={`/movies?status=${ListCatalogMoviesStatus.now_showing}`}
          movies={nowShowingQuery.data?.data ?? []}
          isLoading={nowShowingQuery.isPending}
          isError={nowShowingQuery.isError}
          error={nowShowingQuery.error}
          isRetrying={nowShowingQuery.isFetching}
          onRetry={() => void nowShowingQuery.refetch()}
          emptyMessage={t('No movies are currently showing.')}
        />

        <MovieShelf
          id="coming-soon-heading"
          title={t('Coming Soon')}
          subtitle={t('Arriving soon at CVA')}
          viewAllTo={`/movies?status=${ListCatalogMoviesStatus.coming_soon}`}
          movies={comingSoonQuery.data?.data ?? []}
          isLoading={comingSoonQuery.isPending}
          isError={comingSoonQuery.isError}
          error={comingSoonQuery.error}
          isRetrying={comingSoonQuery.isFetching}
          onRetry={() => void comingSoonQuery.refetch()}
          emptyMessage={t('No upcoming movies are scheduled yet.')}
        />
      </Container>
    </div>
  );
}
