import { MOVIE_GENRES } from '@repo/contracts';
import { keepPreviousData } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon, RotateCwIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { useListCatalogMovies } from '@/api/generated/endpoints/movies/movies';
import type { ListCatalogMoviesStatus } from '@/api/generated/model';
import { Container, headerOffset } from '@/components/layout/container';
import { MovieCard } from '@/components/movie';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { MovieSearchBox } from '@/features/movies/movie-search-box';
import {
  parseMoviesParams,
  serializeMoviesParams,
  toListCatalogMoviesParams,
  type CatalogSort,
  type MoviesQuery,
} from '@/features/movies/movies.search';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';

const ALL = '__all__';
const DEFAULT_SORT = '__default__';
const SKELETON_COUNT = 10;

const STATUS_TABS: { label: string; value?: ListCatalogMoviesStatus }[] = [
  { label: tKey('All') },
  { label: tKey('Now Showing') },
  { label: tKey('Coming Soon') },
].map((tab, index) => ({
  ...tab,
  value: index === 1 ? 'now_showing' : index === 2 ? 'coming_soon' : undefined,
}));

const SORT_OPTIONS: { label: string; value?: CatalogSort }[] = [
  { label: tKey('Default', 'public') },
  { label: tKey('Release date: newest', 'public'), value: 'releaseDate:desc' },
  { label: tKey('Release date: oldest', 'public'), value: 'releaseDate:asc' },
  { label: tKey('Title: A–Z', 'public'), value: 'title:asc' },
  { label: tKey('Title: Z–A', 'public'), value: 'title:desc' },
];

function GridSkeleton() {
  const { t } = useTranslation('public');

  return (
    <div
      aria-busy="true"
      aria-label={t('Loading movies')}
      className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-6 xl:grid-cols-5"
    >
      {Array.from({ length: SKELETON_COUNT }, (_, i) => (
        <div key={i} className="overflow-hidden rounded-xl border border-border bg-card">
          <Skeleton className="aspect-2/3 w-full rounded-none" />
          <div className="space-y-2 p-3.5">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MoviesPage() {
  const { t } = useTranslation(['public', 'common']);
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseMoviesParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListCatalogMoviesParams(query), [query]);
  const listQuery = useListCatalogMovies(apiParams, {
    query: { placeholderData: keepPreviousData },
  });
  const page = listQuery.data;

  const [searchInput, setSearchInput] = useState(query.q ?? '');

  const update = (patch: Partial<MoviesQuery>, replace = false) => {
    setSearchParams(serializeMoviesParams({ ...query, ...patch }), { replace });
  };

  // External q changes (Back/Forward, Clear filters) update the box.
  const [lastQ, setLastQ] = useState(query.q ?? '');
  if ((query.q ?? '') !== lastQ) {
    setLastQ(query.q ?? '');
    setSearchInput(query.q ?? '');
  }

  // An out-of-range page (e.g. a hand-edited URL) is replaced with the last valid one.
  useEffect(() => {
    if (
      !listQuery.isPlaceholderData &&
      page !== undefined &&
      query.page > Math.max(1, page.meta.totalPages)
    ) {
      update({ page: Math.max(1, page.meta.totalPages) }, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, page]);

  const submitSearch = (value: string) => {
    const q = value.trim().slice(0, 100);
    if (q !== (query.q ?? '')) update({ q: q || undefined, page: 1 });
  };

  const hasFilters = !!query.q || query.genre !== undefined || query.status !== undefined;
  const movies = page?.data ?? [];
  const totalPages = page?.meta.totalPages ?? 0;

  return (
    <Container className={cn(headerOffset, 'pb-16')}>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground">{t('Movies')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Browse movies now showing and coming soon at CVA.')}
          </p>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
          <MovieSearchBox
            value={searchInput}
            onChange={setSearchInput}
            onSubmit={submitSearch}
            onClear={() => {
              setSearchInput('');
              if (query.q) update({ q: undefined, page: 1 });
            }}
          />
          <div className="flex flex-wrap items-end gap-3">
            <div
              role="group"
              aria-label={t('Status')}
              className="inline-flex rounded-lg border border-border bg-panel p-1"
            >
              {STATUS_TABS.map((tab) => {
                const selected = query.status === tab.value;
                return (
                  <button
                    key={tab.label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => update({ status: tab.value, page: 1 })}
                    className={cn(
                      'rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors',
                      selected
                        ? 'bg-surface text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {t(tab.label)}
                  </button>
                );
              })}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="movies-genre" className="sr-only">
                {t('Genre')}
              </Label>
              <Select
                value={query.genre ?? ALL}
                onValueChange={(v) =>
                  update({ genre: v === ALL ? undefined : (v as MoviesQuery['genre']), page: 1 })
                }
              >
                <SelectTrigger id="movies-genre" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('All genres')}</SelectItem>
                  {MOVIE_GENRES.map((g) => (
                    <SelectItem key={g} value={g}>
                      {/* i18n-dynamic */}
                      {t(g)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="movies-sort" className="sr-only">
                {t('Sort')}
              </Label>
              <Select
                value={query.sort ?? DEFAULT_SORT}
                onValueChange={(v) =>
                  update({ sort: v === DEFAULT_SORT ? undefined : (v as CatalogSort), page: 1 })
                }
              >
                <SelectTrigger id="movies-sort" className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((o) => (
                    <SelectItem key={o.label} value={o.value ?? DEFAULT_SORT}>
                      {t(o.label)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="pb-2 text-xs text-muted-foreground" aria-live="polite">
              {page ? t('{{count}} movie', { count: page.meta.total }) : ''}
            </p>
          </div>
        </div>

        {listQuery.isLoading ? (
          <GridSkeleton />
        ) : listQuery.isError ? (
          <div className="space-y-3 rounded-xl border border-border bg-panel p-6">
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertDescription className="text-error">
                {getErrorMessage(listQuery.error)}
              </AlertDescription>
            </Alert>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={listQuery.isFetching}
              aria-busy={listQuery.isFetching || undefined}
              onClick={() => void listQuery.refetch()}
            >
              {listQuery.isFetching ? (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCwIcon className="size-4" aria-hidden="true" />
              )}
              {t('Try again')}
            </Button>
          </div>
        ) : movies.length === 0 ? (
          <div className="space-y-3 rounded-xl border border-border bg-panel px-6 py-10 text-center">
            <p className="text-sm text-muted-foreground">
              {hasFilters ? t('No movies match your filters.') : t('No movies are available yet.')}
            </p>
            {hasFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchInput('');
                  update({ q: undefined, genre: undefined, status: undefined, page: 1 });
                }}
              >
                {t('Clear filters')}
              </Button>
            )}
          </div>
        ) : (
          <div
            className={cn(
              'grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-6 xl:grid-cols-5',
              listQuery.isPlaceholderData && 'opacity-60',
            )}
            aria-busy={listQuery.isPlaceholderData || undefined}
          >
            {movies.map((movie) => (
              <MovieCard key={movie.id} movie={movie} />
            ))}
          </div>
        )}

        {totalPages > 1 && (
          <nav aria-label={t('Pagination')} className="flex items-center justify-center gap-3 pt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={query.page <= 1}
              onClick={() => {
                update({ page: query.page - 1 });
                window.scrollTo({ top: 0 });
              }}
            >
              {t('Previous')}
            </Button>
            <span className="text-xs text-muted-foreground">
              {t('Page {{page}} of {{totalPages}}', { page: query.page, totalPages })}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={query.page >= totalPages}
              onClick={() => {
                update({ page: query.page + 1 });
                window.scrollTo({ top: 0 });
              }}
            >
              {t('Next')}
            </Button>
          </nav>
        )}
      </div>
    </Container>
  );
}
