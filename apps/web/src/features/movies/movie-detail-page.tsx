import { can } from '@repo/contracts';
import { ArrowLeftIcon, OctagonXIcon, RotateCwIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useGetMovie } from '@/api/generated/endpoints/movies/movies';
import { ErrorCode } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { isUuid } from '@/features/movies/movie.schema';
import { MovieForm } from '@/features/movies/movie-form';
import { sanitizeMoviesReturnTo } from '@/features/movies/admin-movies.search';

export function MovieDetailPage() {
  const { t } = useTranslation('admin');
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useSession();

  const canManage = !!user && can(user.role, 'movies:manage');
  const validId = isUuid(id);
  const returnTo = sanitizeMoviesReturnTo(
    (location.state as { returnTo?: unknown } | null)?.returnTo,
  );

  const movieQuery = useGetMovie(validId ? id : '', {
    query: { enabled: validId },
  });

  const isNotFound =
    !validId ||
    (movieQuery.error instanceof ApiError &&
      (movieQuery.error.status === 404 || movieQuery.error.code === ErrorCode.MOVIENOT_FOUND));

  const movie = movieQuery.data?.data;

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
          <Link to={returnTo}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to movies')}
          </Link>
        </Button>
        <h1 className="text-2xl font-extrabold tracking-tight">
          {movie ? movie.title : t('Movie details')}
        </h1>
        {movie?.originalTitle && movie.originalTitle !== movie.title ? (
          <p className="text-sm text-muted-foreground">{movie.originalTitle}</p>
        ) : null}
      </div>

      {isNotFound ? (
        <div className="rounded-xl border border-border bg-panel p-8 text-center">
          <h2 className="text-lg font-bold text-foreground">{t('Movie not found')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('This movie record does not exist or may have been deleted.')}
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link to={returnTo}>{t('Return to movies')}</Link>
          </Button>
        </div>
      ) : movieQuery.isPending ? (
        <div role="status" aria-busy="true" aria-label={t('Loading movie')} className="space-y-4">
          <Skeleton className="h-16 w-full rounded-xl" />
          <div className="grid gap-6 xl:grid-cols-3">
            <Skeleton className="h-96 w-full rounded-xl xl:col-span-2" />
            <Skeleton className="h-96 w-full rounded-xl" />
          </div>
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
              <RotateCwIcon className="size-3.5" aria-hidden="true" />
              {t('Try again')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : movie ? (
        <MovieForm
          key={movie.id}
          movie={movie}
          readOnly={!canManage}
          onDeleted={() => {
            void navigate(returnTo, { replace: true });
          }}
        />
      ) : null}
    </div>
  );
}
