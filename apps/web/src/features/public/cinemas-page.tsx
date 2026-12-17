import {
  Building2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  MapPinIcon,
  OctagonXIcon,
  PhoneIcon,
  RotateCwIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { getErrorMessage } from '@/api/errors';
import { useListCatalogCinemas } from '@/api/generated/endpoints/cinemas/cinemas';
import type { CinemaPublic } from '@/api/generated/model';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  buildCinemaSearchParams,
  CINEMAS_PAGE_SIZE,
  extractProvinces,
  formatCinemaAddress,
  MAX_CINEMA_QUERY_LENGTH,
  parseCinemaListQuery,
} from '@/features/public/cinemas.query';
import { cn } from '@/lib/cn';

const ALL_PROVINCES_VALUE = '__all__';
const PROVINCE_LOOKUP_LIMIT = 100;
const SKELETON_CARD_COUNT = 6;

function CinemaGridSkeleton() {
  return (
    <div
      aria-label="Loading cinemas"
      aria-busy="true"
      className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
    >
      {Array.from({ length: SKELETON_CARD_COUNT }, (_, index) => (
        <div key={index} className="space-y-4 rounded-2xl border border-border bg-panel p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-6 w-20 rounded-md" />
          </div>
          <div className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
          <Skeleton className="h-4 w-32" />
        </div>
      ))}
    </div>
  );
}

function CinemaCard({ cinema }: { cinema: CinemaPublic }) {
  const address = formatCinemaAddress(cinema);
  const phone = cinema.phone?.trim();

  return (
    <article className="h-full">
      <Link
        to={`/cinemas/${cinema.slug}`}
        aria-label={`View details for ${cinema.name}`}
        className="group flex h-full flex-col rounded-2xl border border-border bg-panel p-5 transition-colors hover:border-primary/40 hover:bg-surface sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 text-base leading-6 font-bold break-words text-foreground transition-colors group-hover:text-primary">
            {cinema.name}
          </h2>
          {cinema.province && (
            <span className="shrink-0 rounded-md border border-border bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-soft-foreground">
              {cinema.province}
            </span>
          )}
        </div>

        <dl className="mt-4 flex flex-1 flex-col gap-2.5 text-sm text-muted-foreground">
          {address && (
            <div className="flex items-start gap-2.5">
              <dt className="sr-only">Address</dt>
              <MapPinIcon
                className="mt-0.5 size-4 shrink-0 text-subtle-foreground"
                aria-hidden="true"
              />
              <dd className="min-w-0 break-words">{address}</dd>
            </div>
          )}

          {phone && (
            <div className="flex items-center gap-2.5">
              <dt className="sr-only">Contact</dt>
              <PhoneIcon className="size-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
              <dd className="min-w-0 break-words text-soft-foreground">{phone}</dd>
            </div>
          )}
        </dl>

        <div className="mt-5 flex items-center justify-between border-t border-border pt-3.5 text-xs font-semibold text-primary">
          <span>View cinema &amp; showtimes</span>
          <ChevronRightIcon
            className="size-4 transition-transform group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>
      </Link>
    </article>
  );
}

export function CinemasPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const paramsKey = searchParams.toString();
  const query = useMemo(() => parseCinemaListQuery(searchParams), [searchParams]);
  const [draft, setDraft] = useState(() => ({ key: paramsKey, value: query.q }));
  const searchDraft = draft.key === paramsKey ? draft.value : query.q;

  // Always queries the public catalog endpoint (never restricted by staff cinema scope).
  const cinemasQuery = useListCatalogCinemas({
    q: query.q || undefined,
    province: query.province || undefined,
    page: query.page,
    limit: CINEMAS_PAGE_SIZE,
  });

  // Separate cached catalog lookup to populate exact province filter options.
  const provincesQuery = useListCatalogCinemas(
    { page: 1, limit: PROVINCE_LOOKUP_LIMIT },
    { query: { staleTime: 5 * 60_000 } },
  );

  const provinces = useMemo(
    () =>
      extractProvinces(provincesQuery.data?.data ?? cinemasQuery.data?.data ?? [], query.province),
    [provincesQuery.data?.data, cinemasQuery.data?.data, query.province],
  );

  const hasActiveFilters = Boolean(query.q || query.province);
  const cinemas = cinemasQuery.data?.data ?? [];
  const meta = cinemasQuery.data?.meta;

  const updateUrlQuery = (next: { q: string; province: string; page: number }) => {
    const nextParams = buildCinemaSearchParams(next);
    if (nextParams.toString() === searchParams.toString()) return;
    setSearchParams(nextParams);
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = {
      q: searchDraft,
      province: query.province,
      page: 1,
    };
    const nextParams = buildCinemaSearchParams(next);
    setDraft({ key: nextParams.toString(), value: next.q.trim() });
    updateUrlQuery(next);
  };

  const handleProvinceChange = (value: string) => {
    updateUrlQuery({
      q: query.q,
      province: value === ALL_PROVINCES_VALUE ? '' : value,
      page: 1,
    });
  };

  const handleClearFilters = () => {
    setDraft({ key: '', value: '' });
    updateUrlQuery({ q: '', province: '', page: 1 });
  };

  const handlePageChange = (nextPage: number) => {
    updateUrlQuery({
      q: query.q,
      province: query.province,
      page: nextPage,
    });
  };

  return (
    <Container className={cn(headerOffset, 'pb-12 lg:pb-16')}>
      <div className="space-y-6 lg:space-y-8">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
            Cinemas
          </h1>
          <p className="text-sm text-muted-foreground">
            Find CTS Cinema locations, addresses, and contact information across Vietnam.
          </p>
        </div>

        {/* Filter bar synced to URL (q, province, page) */}
        <section
          aria-label="Filter cinemas"
          className="rounded-2xl border border-border bg-panel p-4 sm:p-5"
        >
          <form
            onSubmit={handleSearchSubmit}
            className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px_auto] md:items-end"
          >
            <div className="grid gap-1.5">
              <Label htmlFor="cinema-search">Search cinemas</Label>
              <div className="relative">
                <SearchIcon
                  className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="cinema-search"
                  type="search"
                  value={searchDraft}
                  maxLength={MAX_CINEMA_QUERY_LENGTH}
                  placeholder="Search by name or address..."
                  onChange={(event) => setDraft({ key: paramsKey, value: event.target.value })}
                  className="pl-10"
                />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="cinema-province">Province</Label>
              <Select
                value={query.province || ALL_PROVINCES_VALUE}
                onValueChange={handleProvinceChange}
              >
                <SelectTrigger id="cinema-province" className="h-11">
                  <SelectValue placeholder="All provinces" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_PROVINCES_VALUE}>All provinces</SelectItem>
                  {provinces.map((province) => (
                    <SelectItem key={province} value={province}>
                      {province}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" className="h-11 px-5">
                Search
              </Button>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 px-4"
                  onClick={handleClearFilters}
                >
                  <XIcon className="size-4" aria-hidden="true" />
                  Clear filters
                </Button>
              )}
            </div>
          </form>
        </section>

        {/* Results */}
        {cinemasQuery.isPending ? (
          <CinemaGridSkeleton />
        ) : cinemasQuery.isError ? (
          <section
            aria-label="Cinema list error"
            className="space-y-4 rounded-2xl border border-border bg-panel p-6 sm:p-8"
          >
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertDescription className="text-error">
                {getErrorMessage(cinemasQuery.error)}
              </AlertDescription>
            </Alert>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={cinemasQuery.isFetching}
              aria-busy={cinemasQuery.isFetching || undefined}
              onClick={() => void cinemasQuery.refetch()}
            >
              {cinemasQuery.isFetching ? (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCwIcon className="size-4" aria-hidden="true" />
              )}
              Try again
            </Button>
          </section>
        ) : cinemas.length === 0 ? (
          <section
            aria-label="No cinemas found"
            className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-panel px-6 py-12 text-center"
          >
            <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
              <Building2Icon className="size-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-foreground">
                {hasActiveFilters ? 'No cinemas match your filters' : 'No cinemas available'}
              </h2>
              <p className="text-sm text-muted-foreground">
                {hasActiveFilters
                  ? 'Try adjusting your search keywords or clearing the active filters.'
                  : query.page > 1
                    ? 'There are no cinemas on this page.'
                    : 'No active cinemas are listed right now. Please check back later.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {hasActiveFilters && (
                <Button type="button" variant="outline" onClick={handleClearFilters}>
                  Clear filters
                </Button>
              )}
              {query.page > 1 && (
                <Button type="button" variant="outline" onClick={() => handlePageChange(1)}>
                  Back to page 1
                </Button>
              )}
            </div>
          </section>
        ) : (
          <div className="space-y-6">
            {meta && (
              <p className="text-xs text-muted-foreground">
                Showing {cinemas.length} of {meta.total} {meta.total === 1 ? 'cinema' : 'cinemas'}
                {query.province ? ` in ${query.province}` : ''}
                {query.q ? ` matching "${query.q}"` : ''}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {cinemas.map((cinema) => (
                <CinemaCard key={cinema.id} cinema={cinema} />
              ))}
            </div>

            {meta && meta.totalPages > 1 && (
              <nav
                aria-label="Cinema list pagination"
                className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5"
              >
                <p className="text-sm text-muted-foreground">
                  Page <span className="font-semibold text-foreground">{meta.page}</span> of{' '}
                  <span className="font-semibold text-foreground">{meta.totalPages}</span>
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!meta.hasPreviousPage || cinemasQuery.isFetching}
                    onClick={() => handlePageChange(meta.page - 1)}
                  >
                    <ChevronLeftIcon className="size-4" aria-hidden="true" />
                    Previous
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!meta.hasNextPage || cinemasQuery.isFetching}
                    onClick={() => handlePageChange(meta.page + 1)}
                  >
                    Next
                    <ChevronRightIcon className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </nav>
            )}
          </div>
        )}
      </div>
    </Container>
  );
}
