import { ArrowLeftIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { MovieForm } from '@/features/movies/movie-form';
import { sanitizeMoviesReturnTo } from '@/features/movies/admin-movies.search';

export function MovieNewPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = sanitizeMoviesReturnTo(
    (location.state as { returnTo?: unknown } | null)?.returnTo,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
            <Link to={returnTo}>
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              {t('Back to movies')}
            </Link>
          </Button>
          <h1 className="text-2xl font-extrabold tracking-tight">{t('New movie')}</h1>
          <p className="text-sm text-muted-foreground">
            {t(
              'Create a draft movie record. You can fill optional metadata now or complete it before publishing.',
            )}
          </p>
        </div>
      </div>

      <MovieForm
        onCreated={(created) => {
          void navigate(`/admin/movies/${created.id}`, {
            replace: true,
            state: { returnTo },
          });
        }}
      />
    </div>
  );
}
