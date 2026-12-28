import type { TFunction } from 'i18next';
import { can, DIMENSIONS, EXPERIENCES } from '@repo/contracts';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeftIcon, OctagonXIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import {
  getListMovieVersionsQueryKey,
  useDeleteMovieVersion,
  useListMovieVersions,
  useUpdateMovieVersion,
} from '@/api/generated/endpoints/movie-versions/movie-versions';
import { getGetMovieQueryKey, useGetMovie } from '@/api/generated/endpoints/movies/movies';
import { ErrorCode, MovieVersionStatus, type MovieVersion } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableColumnHeader } from '@/components/data-table/data-table-column-header';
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
import { useSession } from '@/features/auth/session';
import { MovieVersionFormDialog } from '@/features/movies/movie-version-form-dialog';
import {
  PAGE_SIZE,
  parseMovieVersionsParams,
  serializeMovieVersionsParams,
  toListMovieVersionsParams,
} from '@/features/movies/movie-versions.search';
import { isUuid } from '@/features/movies/movie.schema';
import { MovieStatusBadge } from '@/features/movies/movie-status-badge';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';

const ALL = '__all__';
const FULL_LIST = { page: 1, limit: 100 };

function VersionStatusBadge({ status }: { status: MovieVersion['status'] }) {
  const { t } = useTranslation('admin');
  const active = status === MovieVersionStatus.active;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        active
          ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
          : 'border-border bg-white/5 text-muted-foreground',
      )}
    >
      {active ? t('Active') : t('Inactive')}
    </span>
  );
}

function versionLabel(v: MovieVersion, t: TFunction<'admin'>) {
  const parts = [v.dimension, v.experience, v.audioLanguageCode.toUpperCase()];
  if (v.subtitleLanguageCode) {
    parts.push(t('sub {{language}}', { language: v.subtitleLanguageCode.toUpperCase() }));
  }
  return parts.join(' · ');
}

export function MovieVersionsPage() {
  const { t } = useTranslation('admin');
  const { id } = useParams();
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseMovieVersionsParams(searchParams), [searchParams]);
  const apiParams = useMemo(() => toListMovieVersionsParams(query), [query]);
  const canManage = !!user && can(user.role, 'movie-versions:manage');

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<MovieVersion | undefined>(undefined);
  const [deleting, setDeleting] = useState<MovieVersion | undefined>(undefined);

  const update = (patch: Partial<typeof query>) =>
    setSearchParams(serializeMovieVersionsParams({ ...query, ...patch }), { replace: true });

  const validId = isUuid(id);
  const movieQuery = useGetMovie(validId ? id! : '', { query: { enabled: validId } });
  const movie = movieQuery.data?.data;

  const isNotFound =
    !validId ||
    (movieQuery.error instanceof ApiError &&
      (movieQuery.error.status === 404 || movieQuery.error.code === ErrorCode.MOVIENOT_FOUND));

  const listQuery = useListMovieVersions(validId ? id! : '', apiParams, {
    query: { enabled: validId && movieQuery.isSuccess, placeholderData: keepPreviousData },
  });
  const page = listQuery.data;

  // Full list for the dialog's duplicate guard; only trusted when one page covers all.
  const allQuery = useListMovieVersions(validId ? id! : '', FULL_LIST, {
    query: { enabled: validId && movieQuery.isSuccess && dialogOpen },
  });
  const allVersions = allQuery.data?.data;
  const allVersionsComplete =
    allVersions !== undefined && (allQuery.data?.meta.total ?? 0) <= allVersions.length;

  const invalidate = () => {
    void queryClient.invalidateQueries({
      queryKey: getListMovieVersionsQueryKey(validId ? id! : ''),
    });
    void queryClient.invalidateQueries({ queryKey: getGetMovieQueryKey(validId ? id! : '') });
  };

  // Hook-level onSuccess survives the confirm dialog unmounting mid-request.
  const toggleMutation = useUpdateMovieVersion({
    mutation: {
      onSuccess: (res) => {
        toast.success(
          res.data.status === MovieVersionStatus.active
            ? t('Version activated')
            : t('Version deactivated'),
        );
        invalidate();
      },
    },
  });
  const deleteMutation = useDeleteMovieVersion({
    mutation: {
      onSuccess: () => {
        toast.success(t('Version deleted'));
        invalidate();
      },
    },
  });

  const rowError = (error: unknown) => {
    if (
      error instanceof ApiError &&
      (error.code === ErrorCode.MOVIE_VERSIONNOT_FOUND || error.code === ErrorCode.MOVIENOT_FOUND)
    ) {
      toast.error(getErrorMessage(error));
      invalidate();
      return;
    }
    toast.error(getErrorMessage(error));
  };

  const handleToggle = (v: MovieVersion) => {
    toggleMutation.mutate(
      {
        id: v.id,
        data: {
          status:
            v.status === MovieVersionStatus.active
              ? MovieVersionStatus.inactive
              : MovieVersionStatus.active,
        },
      },
      { onError: rowError },
    );
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteMutation.mutateAsync({ id: deleting.id });
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.MOVIE_VERSIONIN_USE) {
        toast.error(
          t("Screenings already use this version, so it can't be deleted. Deactivate it instead."),
        );
      } else {
        rowError(error);
      }
    }
    // Resolve in all cases so the dialog closes; handled errors were already toasted.
  };

  // An out-of-range page (e.g. deleting the last row) is replaced with the last valid one.
  useEffect(() => {
    if (
      page !== undefined &&
      !listQuery.isPlaceholderData &&
      query.page > Math.max(1, page.meta.totalPages)
    ) {
      update({ page: Math.max(1, page.meta.totalPages) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.page, page]);

  const hasFilters = !!query.status || !!query.dimension || !!query.experience;

  const columns = useMemo<ColumnDef<MovieVersion>[]>(() => {
    const cols: ColumnDef<MovieVersion>[] = [
      {
        id: 'format',
        accessorFn: (v) => `${v.dimension} ${v.experience}`,
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Format')} />,
        cell: ({ row }) => `${row.original.dimension} · ${row.original.experience}`,
      },
      {
        accessorKey: 'audioLanguageCode',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Audio')} />,
        cell: ({ row }) => (
          <span className="font-mono text-xs uppercase">{row.original.audioLanguageCode}</span>
        ),
      },
      {
        accessorKey: 'subtitleLanguageCode',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Subtitles')} />,
        cell: ({ row }) =>
          row.original.subtitleLanguageCode ? (
            <span className="font-mono text-xs uppercase">{row.original.subtitleLanguageCode}</span>
          ) : (
            <span className="text-muted-foreground">{t('None')}</span>
          ),
      },
      {
        accessorKey: 'status',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Status')} />,
        cell: ({ row }) => <VersionStatusBadge status={row.original.status} />,
      },
      {
        accessorKey: 'updatedAt',
        header: ({ column }) => <DataTableColumnHeader column={column} title={t('Updated')} />,
        cell: ({ row }) => formatDate(row.original.updatedAt),
      },
    ];
    if (canManage) {
      cols.push({
        id: 'actions',
        enableSorting: false,
        cell: ({ row }) => {
          const v = row.original;
          const active = v.status === MovieVersionStatus.active;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('Edit {{title}}', { title: versionLabel(v, t) })}
                onClick={() => {
                  setEditing(v);
                  setDialogOpen(true);
                }}
              >
                <PencilIcon className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={
                  active
                    ? t('Deactivate {{title}}', { title: versionLabel(v, t) })
                    : t('Activate {{title}}', { title: versionLabel(v, t) })
                }
                disabled={toggleMutation.isPending}
                onClick={() => handleToggle(v)}
              >
                {active ? t('Deactivate') : t('Activate')}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t('Delete {{title}}', { title: versionLabel(v, t) })}
                onClick={() => setDeleting(v)}
              >
                <Trash2Icon className="size-4" />
              </Button>
            </div>
          );
        },
      });
    }
    return cols;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage, toggleMutation.isPending]);

  const filtersRow = (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="version-status" className="text-xs">
          {t('Status')}
        </Label>
        <Select
          value={query.status ?? ALL}
          onValueChange={(v) =>
            update({ status: v === ALL ? undefined : (v as typeof query.status), page: 1 })
          }
        >
          <SelectTrigger id="version-status" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('All')}</SelectItem>
            <SelectItem value="active">{t('Active')}</SelectItem>
            <SelectItem value="inactive">{t('Inactive')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="version-dimension" className="text-xs">
          {t('Dimension')}
        </Label>
        <Select
          value={query.dimension ?? ALL}
          onValueChange={(v) =>
            update({ dimension: v === ALL ? undefined : (v as typeof query.dimension), page: 1 })
          }
        >
          <SelectTrigger id="version-dimension" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('All')}</SelectItem>
            {DIMENSIONS.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="version-experience" className="text-xs">
          {t('Experience')}
        </Label>
        <Select
          value={query.experience ?? ALL}
          onValueChange={(v) =>
            update({ experience: v === ALL ? undefined : (v as typeof query.experience), page: 1 })
          }
        >
          <SelectTrigger id="version-experience" className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('All')}</SelectItem>
            {EXPERIENCES.map((x) => (
              <SelectItem key={x} value={x}>
                {x}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            update({ status: undefined, dimension: undefined, experience: undefined, page: 1 })
          }
        >
          {t('Clear filters')}
        </Button>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
            <Link to={`/admin/movies/${id}`}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              {t('Back to movie')}
            </Link>
          </Button>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-extrabold tracking-tight">
              {movie ? t('Versions · {{title}}', { title: movie.title }) : t('Movie versions')}
            </h1>
            {movie && <MovieStatusBadge status={movie.status} />}
          </div>
        </div>
        {canManage && movieQuery.isSuccess && movie && (
          <Button
            onClick={() => {
              setEditing(undefined);
              setDialogOpen(true);
            }}
          >
            <PlusIcon className="size-4" aria-hidden="true" />
            {t('Add version')}
          </Button>
        )}
      </div>

      {isNotFound ? (
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <h2 className="text-lg font-bold text-foreground">{t('Movie not found')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('This movie record does not exist or may have been deleted.')}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to="/admin/movies">{t('Return to movies')}</Link>
          </Button>
        </div>
      ) : movieQuery.isPending ? (
        <div role="status" aria-busy="true" aria-label={t('Loading movie')} className="space-y-4">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : movieQuery.isError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-error">
            <span>{getErrorMessage(movieQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={movieQuery.isFetching}
              onClick={() => void movieQuery.refetch()}
            >
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {!canManage && (
            <p className="text-sm text-muted-foreground">
              {t('You have read-only access to movie versions.')}
            </p>
          )}
          {filtersRow}
          <DataTable
            columns={columns}
            data={page?.data}
            label={t('Movie versions')}
            isLoading={listQuery.isLoading}
            error={listQuery.error}
            onRetry={() => void listQuery.refetch()}
            emptyMessage={
              hasFilters
                ? t('No versions match your filters.')
                : t('No versions yet. Add the first one to publish the movie.')
            }
            pagination={{ pageIndex: query.page - 1, pageSize: PAGE_SIZE }}
            onPaginationChange={(p) => update({ page: p.pageIndex + 1 })}
            rowCount={page?.meta.total ?? 0}
            getRowId={(row) => row.id}
          />
        </>
      )}

      {canManage && movieQuery.isSuccess && movie && (
        <>
          <MovieVersionFormDialog
            open={dialogOpen}
            onOpenChange={setDialogOpen}
            movieId={id!}
            version={editing}
            allVersions={allVersions}
            allVersionsComplete={allVersionsComplete}
          />
          <ConfirmDialog
            open={deleting !== undefined}
            onOpenChange={(open) => {
              if (!open) setDeleting(undefined);
            }}
            variant="destructive"
            title={t('Delete version {{version}}?', {
              version: deleting ? versionLabel(deleting, t) : '',
            })}
            description={t(
              'This cannot be undone. Versions used by a screening cannot be deleted.',
            )}
            confirmLabel={t('Delete')}
            onConfirm={handleDelete}
          />
        </>
      )}
    </div>
  );
}
