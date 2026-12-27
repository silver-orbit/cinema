import { ArrowLeft, Loader2, Play, Ticket } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { useGetCatalogMovie } from '@/api/generated/endpoints/movies/movies';
import type { MovieDetail } from '@/api/generated/model';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { Container, headerOffset } from '@/components/layout/container';
import {
  AgeBadge,
  GenreTag,
  isAgeRating,
  MOVIE_STATUS_LABELS,
  MoviePoster,
} from '@/components/movie';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { ScreeningSelector } from '@/features/showtimes/screening-selector/screening-selector';
import { formatDate, formatScreeningVersion } from '@/lib/format';
import { ShareMovieButton } from './share-movie-button';

function youtubeEmbedUrl(url: string): string | null {
  let id: string | null = null;
  try {
    const u = new URL(url);
    if (u.hostname === 'youtu.be') {
      id = u.pathname.slice(1).split('/')[0] || null;
    } else if (u.hostname.endsWith('youtube.com') || u.hostname.endsWith('youtube-nocookie.com')) {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else if (u.pathname.startsWith('/embed/')) id = u.pathname.slice(7).split('/')[0];
      else if (u.pathname.startsWith('/shorts/')) id = u.pathname.slice(8).split('/')[0];
    }
  } catch {
    return null;
  }
  return id && /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
}

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-white/55">{label}</dt>
      <dd className="text-white/95">{children}</dd>
    </>
  );
}

function DetailSkeleton() {
  return (
    <Container className={`${headerOffset} flex flex-col gap-10 pb-16`}>
      <Skeleton className="h-4 w-28" />
      <div className="flex flex-col gap-8 md:flex-row">
        <Skeleton className="aspect-2/3 w-44 rounded-xl" />
        <div className="flex flex-1 flex-col gap-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    </Container>
  );
}

export function PublicMovieDetailPage() {
  const { t } = useTranslation(['public', 'common']);
  const { slug = '' } = useParams();
  const query = useGetCatalogMovie(slug);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const showtimesHeading = useRef<HTMLHeadingElement>(null);

  if (query.isPending) {
    return <DetailSkeleton />;
  }
  if (query.isError) {
    const notFound =
      query.error instanceof ApiError &&
      (query.error.status === 404 || query.error.code === 'MOVIE.NOT_FOUND');
    if (notFound) {
      return (
        <Container className={`${headerOffset} flex flex-col items-center gap-4 py-24 text-center`}>
          <h1 className="text-3xl font-extrabold">{t('Movie not found')}</h1>
          <p className="text-muted-foreground">
            {t('This movie is not available or has been removed.')}
          </p>
          <Button asChild variant="secondary">
            <Link to="/movies">{t('Back to movies')}</Link>
          </Button>
        </Container>
      );
    }
    return (
      <Container className={`${headerOffset} flex flex-col items-center gap-4 py-24`}>
        <Alert variant="error">
          <AlertDescription className="text-error">{getErrorMessage(query.error)}</AlertDescription>
        </Alert>
        <Button variant="secondary" onClick={() => query.refetch()} disabled={query.isFetching}>
          {query.isFetching && <Loader2 className="animate-spin" aria-hidden />}
          {t('Try again')}
        </Button>
      </Container>
    );
  }

  const movie: MovieDetail = query.data.data;
  const embedUrl = movie.trailerUrl ? youtubeEmbedUrl(movie.trailerUrl) : null;
  const selectorStart = movie.releaseDate > businessToday() ? movie.releaseDate : businessToday();

  const scrollToShowtimes = () => {
    showtimesHeading.current?.focus();
    showtimesHeading.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div>
      <div className="relative">
        <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
          {movie.backdropUrl && (
            <img src={movie.backdropUrl} alt="" className="size-full object-cover object-top" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-background/30" />
          <div className="absolute inset-0 bg-gradient-to-r from-background/80 via-transparent to-background/80" />
        </div>

        <Container className={`${headerOffset} relative flex flex-col gap-8 pb-10`}>
          <Link
            to="/movies"
            className="flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            {t('Back to movies')}
          </Link>

          <div className="flex flex-col gap-8 md:flex-row md:items-end">
            <MoviePoster
              src={movie.posterUrl}
              alt={movie.title}
              width={280}
              height={420}
              loading="eager"
              fetchPriority="high"
              className="w-36 shrink-0 overflow-hidden rounded-xl shadow-2xl sm:w-44 lg:w-56"
            />
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-1">
                <h1 className="text-4xl font-extrabold tracking-tight lg:text-5xl">
                  {movie.title}
                </h1>
                {movie.originalTitle && movie.originalTitle !== movie.title && (
                  <p className="text-lg text-muted-foreground italic">{movie.originalTitle}</p>
                )}
              </div>

              <dl className="grid max-w-xl grid-cols-[110px_1fr] gap-x-4 gap-y-2.5 text-[13px]">
                <MetaRow label={t('Rating')}>
                  {isAgeRating(movie.ageRating) ? (
                    <AgeBadge rating={movie.ageRating} />
                  ) : (
                    (movie.ageRating ?? t('Unrated'))
                  )}
                </MetaRow>
                <MetaRow label={t('Genres')}>
                  {movie.genres.length > 0 ? (
                    <span className="flex flex-wrap gap-1.5">
                      {movie.genres.map((g) => (
                        <Link
                          key={g}
                          to={`/movies?genre=${encodeURIComponent(g)}`}
                          className="hover:underline"
                        >
                          <GenreTag>
                            {/* i18n-dynamic */}
                            {t(g)}
                          </GenreTag>
                        </Link>
                      ))}
                    </span>
                  ) : (
                    <span className="text-white/55">—</span>
                  )}
                </MetaRow>
                <MetaRow label={t('Release date')}>{formatDate(movie.releaseDate)}</MetaRow>
                <MetaRow label={t('Duration')}>
                  {movie.durationMinutes != null
                    ? t('{{minutes}} min', { minutes: movie.durationMinutes })
                    : '—'}
                </MetaRow>
                <MetaRow label={t('Status')}>
                  {/* i18n-dynamic */}
                  {t(MOVIE_STATUS_LABELS[movie.status])}
                </MetaRow>
                {movie.directorNames.length > 0 && (
                  <MetaRow label={t('Director')}>{movie.directorNames.join(', ')}</MetaRow>
                )}
                {movie.castNames.length > 0 && (
                  <MetaRow label={t('Cast')}>{movie.castNames.join(', ')}</MetaRow>
                )}
                {movie.formats.length > 0 && (
                  <MetaRow label={t('Formats')}>
                    <span className="flex flex-wrap gap-1.5">
                      {movie.formats.map((f) => (
                        <GenreTag key={f.id} className="max-w-full whitespace-normal">
                          {formatScreeningVersion(f)}
                        </GenreTag>
                      ))}
                    </span>
                  </MetaRow>
                )}
              </dl>

              {movie.synopsis && (
                <p className="max-w-2xl text-sm leading-6 text-white/80">{movie.synopsis}</p>
              )}

              <div className="flex flex-wrap gap-3">
                <Button size="lg" onClick={scrollToShowtimes}>
                  <Ticket aria-hidden />
                  {t('Buy tickets')}
                </Button>
                <ShareMovieButton slug={movie.slug} title={movie.title} />
                {movie.trailerUrl &&
                  (embedUrl ? (
                    <Button size="lg" variant="secondary" onClick={() => setTrailerOpen(true)}>
                      <Play aria-hidden />
                      {t('Watch trailer')}
                    </Button>
                  ) : (
                    <Button size="lg" variant="secondary" asChild>
                      <a href={movie.trailerUrl} target="_blank" rel="noopener noreferrer">
                        <Play aria-hidden />
                        {t('Watch trailer')}
                      </a>
                    </Button>
                  ))}
              </div>
            </div>
          </div>
        </Container>
      </div>

      <Container className="pb-16">
        <section id="showtimes" aria-labelledby="showtimes-heading" className="flex flex-col gap-6">
          <h2
            id="showtimes-heading"
            ref={showtimesHeading}
            tabIndex={-1}
            className="scroll-mt-28 lg:scroll-mt-32 text-2xl font-extrabold outline-none"
          >
            {t('Showtimes')}
          </h2>
          <ScreeningSelector movieId={movie.id} startDate={selectorStart} />
        </section>
      </Container>

      {embedUrl && (
        <Dialog open={trailerOpen} onOpenChange={setTrailerOpen}>
          <DialogContent className="max-w-3xl">
            <DialogTitle>{t('{{title}} trailer', { title: movie.title })}</DialogTitle>
            <div className="aspect-video w-full overflow-hidden rounded-lg bg-black">
              <iframe
                src={embedUrl}
                title={t('{{title}} trailer', { title: movie.title })}
                className="size-full"
                allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
              />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
