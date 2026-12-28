import type { ChatMovie } from '@repo/contracts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { MovieCardStatus } from '@/api/generated/model';
import { AgeBadge } from '@/components/movie/age-badge';
import { genreLabel } from '@/components/movie/genre-label';
import { MoviePoster } from '@/components/movie/movie-poster';
import { isAgeRating } from '@/components/movie/types';
import { formatDate } from '@/lib/format';

export function MovieCards({ movies }: { movies: ChatMovie[] }) {
  const { t } = useTranslation(['public', 'common']);

  return (
    <ul className="-mx-4 flex scrollbar-none snap-x gap-3 overflow-x-auto px-4">
      {movies.map((movie) => {
        const meta =
          movie.status === MovieCardStatus.coming_soon
            ? t('From {{date}}', { date: formatDate(movie.releaseDate) })
            : [
                movie.durationMinutes && t('{{minutes}} min', { minutes: movie.durationMinutes }),
                movie.genres[0] && genreLabel(movie.genres[0]),
              ]
                .filter(Boolean)
                .join(', ');
        return (
          <li key={movie.id} className="w-32 shrink-0 snap-start scroll-ml-4">
            <Link to={`/movies/${movie.slug}`} className="group block space-y-2">
              <span className="relative block aspect-2/3 overflow-hidden rounded-xl bg-surface-2 ring-1 ring-white/10 transition group-hover:ring-primary/60">
                <MoviePoster
                  src={movie.posterUrl}
                  alt=""
                  decorative
                  width={128}
                  height={192}
                  loading="lazy"
                  imgClassName="transition-transform duration-300 group-hover:scale-105"
                />
                {isAgeRating(movie.ageRating) && (
                  <span className="absolute top-2 left-2">
                    <AgeBadge rating={movie.ageRating} />
                  </span>
                )}
              </span>
              <span className="block">
                <span className="line-clamp-2 text-[13px]/4.5 font-semibold group-hover:text-primary">
                  {movie.title}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-faint-foreground">
                  {meta}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
