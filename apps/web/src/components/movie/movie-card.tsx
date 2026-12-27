import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { AgeBadge } from '@/components/movie/age-badge';
import { GenreTag } from '@/components/movie/genre-tag';
import { MoviePoster } from '@/components/movie/movie-poster';
import { isAgeRating, MOVIE_STATUS_LABELS, type MovieSummary } from '@/components/movie/types';
import { cn } from '@/lib/cn';
import { formatMovieMeta, parseReleaseYear } from '@/lib/format';

type MovieCardProps = {
  movie: MovieSummary;
  className?: string;
};

export function MovieCard({ movie, className }: MovieCardProps) {
  const { t } = useTranslation();
  const releaseYear = parseReleaseYear(movie.releaseDate);
  const meta = formatMovieMeta(movie.durationMinutes, releaseYear);

  return (
    <article className={cn('h-full', className)}>
      <Link
        to={`/movies/${movie.slug}`}
        aria-label={t('View details for {{title}}', { title: movie.title })}
        className="group flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg transition-colors hover:border-white/15"
      >
        <div className="relative aspect-2/3 w-full shrink-0 overflow-hidden bg-surface-2">
          <MoviePoster
            src={movie.posterUrl}
            alt={t('{{title}} poster', { title: movie.title })}
            width={240}
            height={360}
            loading="lazy"
            imgClassName="transition-transform duration-300 group-hover:scale-105"
          />
          <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-1.5">
            {isAgeRating(movie.ageRating) ? (
              <AgeBadge rating={movie.ageRating} />
            ) : (
              movie.ageRating && (
                <span className="inline-flex items-center rounded-sm bg-surface-2/90 px-2 py-0.5 text-[10px] leading-[15px] font-bold tracking-wide whitespace-nowrap text-foreground">
                  {movie.ageRating}
                </span>
              )
            )}
            <span className="rounded-sm bg-black/60 px-2 py-0.5 text-[10px] leading-[15px] font-semibold text-soft-foreground backdrop-blur-xs">
              {/* i18n-dynamic */}
              {t(MOVIE_STATUS_LABELS[movie.status])}
            </span>
          </div>
        </div>

        <div className="flex flex-1 flex-col p-3.5">
          <h3 className="line-clamp-2 text-sm leading-5 font-bold text-foreground transition-colors group-hover:text-primary">
            {movie.title}
          </h3>

          {movie.genres.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {movie.genres.map((genre) => (
                <GenreTag key={genre}>
                  {/* i18n-dynamic */}
                  {t(genre)}
                </GenreTag>
              ))}
            </div>
          )}

          {meta && (
            <p className="mt-auto pt-3 text-[11px] leading-[16.5px] text-muted-foreground">
              {meta}
            </p>
          )}
        </div>
      </Link>
    </article>
  );
}
