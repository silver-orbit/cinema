import { can, MOVIE_GENRES, type MovieGenre } from '@repo/contracts';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import {
  ArchiveIcon,
  EyeIcon,
  FilmIcon,
  OctagonXIcon,
  PencilIcon,
  PlusIcon,
  RocketIcon,
  SparklesIcon,
  Trash2Icon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getGetMovieQueryKey,
  getListCatalogMoviesQueryKey,
  getListMoviesQueryKey,
  useArchiveMovie,
  useDeleteMovie,
  useListMovies,
  usePublishMovie,
} from '@/api/generated/endpoints/movies/movies';
import {
  ErrorCode,
  ListMoviesStatus,
  MovieAdminStatus,
  type MovieAdmin,
} from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
import { genreLabel } from '@/components/movie/genre-label';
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
import { useSession } from '@/features/auth/session';
import { extractMissingPublishFields } from '@/features/movies/movie.schema';
import { MovieStatusBadge } from '@/features/movies/movie-status-badge';
import {
  DEFAULT_MOVIE_SORT,
  PAGE_SIZE,
  parseMoviesParams,
  serializeMoviesParams,
  toListMoviesParams,
  type MovieSortField,
} from '@/features/movies/admin-movies.search';
import { formatDate } from '@/lib/format';

const ALL = '__all__';

type PendingAction =
  | { kind: 'publish'; movie: MovieAdmin }
  | { kind: 'archive'; movie: MovieAdmin }
  | { kind: 'delete'; movie: MovieAdmin };

type ListActionError = {
  movieId: string;
  movieTitle: string;
  message: string;
  missingLabels?: string[];
  missingVersions?: boolean;
};

export function MoviesPage() {
  const { t } = useTranslation('admin');
  const { user } = useSession();
  const queryClient = useQueryClient();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseMoviesParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListMoviesParams(query), [query]);
  const canManage = !!user && can(user.role, 'movies:manage');

  const [searchInput, setSearchInput] = useState(query.q ?? '');
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionError, setActionError] = useState<ListActionError | null>(null);

  const returnTo = `${location.pathname}${location.search}`;

  const update = (patch: Partial<typeof query>, replace = false) => {
    const draftQ = searchInput.trim() || undefined;
    const merged = {
      ...query,
      q: 'q' in patch ? patch.q : draftQ,
      ...patch,
    };
    setSearchParams(serializeMoviesParams(merged), { replace });
  };

  // Always keep a ref to the latest URL params so debounced typing merges safely.
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchInput.trim();
      const latest = parseMoviesParams(searchParamsRef.current);
      if (trimmed === (latest.q ?? '')) return;
      setSearchParams(serializeMoviesParams({ ...latest, q: trimmed || undefined, page: 1 }), {
        replace: true,
      });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  // Sync external URL changes (Back/Forward, Clear filters) back into the search input.
  const [lastQ, setLastQ] = useState(query.q ?? '');
  if ((query.q ?? '') !== lastQ) {
    setLastQ(query.q ?? '');
    if (searchInput.trim() !== (query.q ?? '')) setSearchInput(query.q ?? '');
  }

  const listQuery = useListMovies(apiParams, {
    query: { placeholderData: keepPreviousData },
  });
  const page = listQuery.data;

  const invalidateMovies = () => {
    void queryClient.invalidateQueries({ queryKey: getListMoviesQueryKey() });
    void queryClient.invalidateQueries({ queryKey: getListCatalogMoviesQueryKey() });
  };

  const publishMutation = usePublishMovie({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetMovieQueryKey(response.data.id), response);
        invalidateMovies();
        setActionError(null);
        toast.success(t('"{{title}}" published', { title: response.data.title }));
      },
    },
  });

  const archiveMutation = useArchiveMovie({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetMovieQueryKey(response.data.id), response);
        invalidateMovies();
        setActionError(null);
        toast.success(t('"{{title}}" archived', { title: response.data.title }));
      },
    },
  });

  const deleteMutation = useDeleteMovie({
    mutation: {
      onSuccess: (_data, variables) => {
        queryClient.removeQueries({ queryKey: getGetMovieQueryKey(variables.id) });
        invalidateMovies();
        setActionError(null);
        toast.success(t('Draft movie deleted'));
      },
    },
  });

  // Replace out-of-range page numbers (e.g. after deleting the last row on a page).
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

  const hasFilters = !!query.q || query.status !== undefined || query.genre !== undefined;

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const { kind, movie } = pendingAction;
    try {
      if (kind === 'publish') {
        await publishMutation.mutateAsync({ id: movie.id });
      } else if (kind === 'archive') {
        await archiveMutation.mutateAsync({ id: movie.id });
      } else {
        await deleteMutation.mutateAsync({ id: movie.id });
      }
    } catch (error) {
      if (
        kind === 'publish' &&
        error instanceof ApiError &&
        error.code === ErrorCode.MOVIEINCOMPLETE
      ) {
        const missing = extractMissingPublishFields(error.errors);
        setActionError({
          movieId: movie.id,
          movieTitle: movie.title,
          message: t('"{{title}}" cannot be published yet. Missing requirements:', {
            title: movie.title,
          }),
          missingLabels: missing.labels.length > 0 ? missing.labels : undefined,
          missingVersions: missing.missingVersions,
        });
        toast.error(getErrorMessage(error));
        return;
      }

      const message =
        kind === 'archive' && error instanceof ApiError && error.code === ErrorCode.MOVIESCHEDULED
          ? t('Cannot archive "{{title}}" while running or upcoming screenings exist.', {
              title: movie.title,
            })
          : getErrorMessage(error);
      setActionError({
        movieId: movie.id,
        movieTitle: movie.title,
        message,
      });
      toast.error(message);
      if (error instanceof ApiError && error.code === ErrorCode.MOVIENOT_FOUND) {
        invalidateMovies();
      }
    }
  };

  const columns = useMemo<ColumnDef<MovieAdmin>[]>(() => {
    return [
      {
        accessorKey: 'title',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Movie')} />,
        cell: ({ row }) => {
          const movie = row.original;
          return (
            <div className="flex min-w-52 items-center gap-3">
              {movie.posterUrl ? (
                <img
                  src={movie.posterUrl}
                  alt=""
                  width={36}
                  height={54}
                  loading="lazy"
                  className="h-13.5 w-9 shrink-0 rounded border border-border object-cover"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="flex h-13.5 w-9 shrink-0 items-center justify-center rounded border border-border bg-surface-2 text-muted-foreground"
                >
                  <FilmIcon className="size-4" />
                </div>
              )}
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Link
                    to={`/admin/movies/${movie.id}`}
                    state={{ returnTo }}
                    className="truncate font-semibold text-foreground hover:text-primary hover:underline"
                  >
                    {movie.title}
                  </Link>
                  {movie.isFeatured ? (
                    <SparklesIcon
                      className="size-3.5 shrink-0 text-primary"
                      aria-label={t('Featured')}
                    />
                  ) : null}
                </div>
                <p className="truncate font-mono text-xs text-muted-foreground">{movie.slug}</p>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'status',
        enableSorting: false,
        header: t('Status'),
        cell: ({ row }) => <MovieStatusBadge status={row.original.status} />,
      },
      {
        id: 'genres',
        enableSorting: false,
        header: t('Genres'),
        cell: ({ row }) => {
          const genres = row.original.genres;
          if (genres.length === 0) {
            return <span className="text-muted-foreground">—</span>;
          }
          const visible = genres.slice(0, 2);
          const extra = genres.length - visible.length;
          return (
            <div className="flex flex-wrap gap-1">
              {visible.map((g) => (
                <span
                  key={g}
                  className="rounded bg-white/5 px-1.5 py-0.5 text-xs text-muted-foreground"
                >
                  {genreLabel(g)}
                </span>
              ))}
              {extra > 0 ? (
                <span className="rounded bg-white/5 px-1.5 py-0.5 text-xs text-muted-foreground">
                  +{extra}
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        accessorKey: 'releaseDate',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Release')} />,
        cell: ({ row }) =>
          row.original.releaseDate ? (
            <span className="whitespace-nowrap">{formatDate(row.original.releaseDate)}</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
      {
        id: 'runtime',
        enableSorting: false,
        header: t('Details'),
        cell: ({ row }) => {
          const { durationMinutes, ageRating } = row.original;
          const parts: string[] = [];
          if (durationMinutes !== null)
            parts.push(t('{{minutes}} min', { minutes: durationMinutes }));
          if (ageRating) parts.push(ageRating);
          return parts.length > 0 ? (
            <span className="whitespace-nowrap text-muted-foreground">{parts.join(' · ')}</span>
          ) : (
            <span className="text-muted-foreground">—</span>
          );
        },
      },
      {
        accessorKey: 'createdAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Created')} />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap">{formatDate(row.original.createdAt)}</span>
        ),
      },
      {
        id: 'actions',
        enableSorting: false,
        cell: ({ row }) => {
          const movie = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                asChild
                variant="ghost"
                size="icon"
                aria-label={
                  canManage
                    ? t('Edit {{title}}', { title: movie.title })
                    : t('View {{title}}', { title: movie.title })
                }
              >
                <Link to={`/admin/movies/${movie.id}`} state={{ returnTo }}>
                  {canManage ? <PencilIcon className="size-4" /> : <EyeIcon className="size-4" />}
                </Link>
              </Button>
              {canManage && movie.status !== MovieAdminStatus.published ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('Publish {{title}}', { title: movie.title })}
                  onClick={() => setPendingAction({ kind: 'publish', movie })}
                >
                  <RocketIcon className="size-4" />
                </Button>
              ) : null}
              {canManage && movie.status === MovieAdminStatus.published ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('Archive {{title}}', { title: movie.title })}
                  onClick={() => setPendingAction({ kind: 'archive', movie })}
                >
                  <ArchiveIcon className="size-4" />
                </Button>
              ) : null}
              {canManage && movie.status === MovieAdminStatus.draft ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('Delete {{title}}', { title: movie.title })}
                  onClick={() => setPendingAction({ kind: 'delete', movie })}
                >
                  <Trash2Icon className="size-4" />
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ];
  }, [canManage, returnTo, t]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">{t('Movies')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Manage draft, published and archived movie records across the catalog.')}
          </p>
        </div>
        {canManage ? (
          <Button asChild>
            <Link to="/admin/movies/new" state={{ returnTo }}>
              <PlusIcon className="size-4" aria-hidden="true" />
              {t('New movie')}
            </Link>
          </Button>
        ) : null}
      </div>

      {actionError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="space-y-2 text-error">
            <p>{actionError.message}</p>
            {actionError.missingLabels && actionError.missingLabels.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-5 text-xs">
                {actionError.missingLabels.map((label) => (
                  <li key={label}>{/* i18n-dynamic */ t(label)}</li>
                ))}
              </ul>
            ) : null}
            <div className="flex flex-wrap gap-3 text-xs font-semibold">
              <Link
                to={`/admin/movies/${actionError.movieId}`}
                state={{ returnTo }}
                className="underline underline-offset-4 hover:opacity-80"
              >
                {t('Edit {{title}}', { title: actionError.movieTitle })}
              </Link>
              {actionError.missingVersions ? (
                <Link
                  to={`/admin/movies/${actionError.movieId}/versions`}
                  className="underline underline-offset-4 hover:opacity-80"
                >
                  {t('Manage movie versions')}
                </Link>
              ) : null}
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="movies-search" className="text-xs">
            {t('Search')}
          </Label>
          <Input
            id="movies-search"
            placeholder={t('Title, original title or slug…')}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="w-64"
          />
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="movies-status" className="text-xs">
            {t('Status')}
          </Label>
          <Select
            value={query.status ?? ALL}
            onValueChange={(v) =>
              update({ status: v === ALL ? undefined : (v as ListMoviesStatus), page: 1 }, true)
            }
          >
            <SelectTrigger id="movies-status" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All statuses')}</SelectItem>
              <SelectItem value={ListMoviesStatus.draft}>{t('Draft')}</SelectItem>
              <SelectItem value={ListMoviesStatus.published}>{t('Published')}</SelectItem>
              <SelectItem value={ListMoviesStatus.archived}>{t('Archived')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid gap-1.5">
          <Label htmlFor="movies-genre" className="text-xs">
            {t('Genre')}
          </Label>
          <Select
            value={query.genre ?? ALL}
            onValueChange={(v) =>
              update({ genre: v === ALL ? undefined : (v as MovieGenre), page: 1 }, true)
            }
          >
            <SelectTrigger id="movies-genre" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('All genres')}</SelectItem>
              {MOVIE_GENRES.map((genre) => (
                <SelectItem key={genre} value={genre}>
                  {genreLabel(genre)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {hasFilters ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchInput('');
              update({ q: undefined, status: undefined, genre: undefined, page: 1 }, true);
            }}
          >
            {t('Clear filters')}
          </Button>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={page?.data}
        label={t('Movies')}
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        emptyMessage={hasFilters ? t('No movies match your filters.') : t('No movies yet.')}
        sorting={[{ id: query.sort.id, desc: query.sort.desc }]}
        onSortingChange={(sorting: SortingState) => {
          const next = sorting[0]
            ? { id: sorting[0].id as MovieSortField, desc: sorting[0].desc }
            : DEFAULT_MOVIE_SORT;
          update({ sort: next, page: 1 });
        }}
        pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
        onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
        rowCount={page?.meta.total ?? 0}
        getRowId={(row) => row.id}
      />

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        variant={pendingAction?.kind === 'delete' ? 'destructive' : 'default'}
        title={
          pendingAction?.kind === 'publish'
            ? t('Publish "{{title}}"?', { title: pendingAction.movie.title })
            : pendingAction?.kind === 'archive'
              ? t('Archive "{{title}}"?', { title: pendingAction.movie.title })
              : pendingAction
                ? t('Delete draft "{{title}}"?', { title: pendingAction.movie.title })
                : ''
        }
        description={
          pendingAction?.kind === 'publish'
            ? t(
                'This movie will appear in the public catalog once all required fields and an active version exist.',
              )
            : pendingAction?.kind === 'archive'
              ? t(
                  'Archiving hides the movie from the public catalog. Movies with running or upcoming screenings cannot be archived.',
                )
              : t(
                  'This cannot be undone. Draft movies with versions or referenced by any screening cannot be deleted.',
                )
        }
        confirmLabel={
          pendingAction?.kind === 'publish'
            ? t('Publish')
            : pendingAction?.kind === 'archive'
              ? t('Archive')
              : t('Delete draft')
        }
        onConfirm={handleConfirmAction}
      />
    </div>
  );
}
