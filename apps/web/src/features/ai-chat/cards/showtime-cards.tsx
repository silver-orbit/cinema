import type { ChatShowtime } from '@repo/contracts';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { MoviePoster } from '@/components/movie/movie-poster';
import { formatDate, formatDateMinute, formatTime } from '@/lib/format';
import { cardSurface } from './card-surface';
import { saleState } from './sale-state';

export function ShowtimeCards({ showtimes }: { showtimes: ChatShowtime[] }) {
  return (
    <ul className="grid gap-2 @xl:grid-cols-2">
      {groupByScreening(showtimes).map(([first, ...rest]) => (
        <li key={first.id} className={cn(cardSurface, 'flex gap-3 p-2.5')}>
          <span className="h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-surface-2">
            <MoviePoster
              src={first.movie.posterUrl}
              alt=""
              decorative
              width={56}
              height={80}
              loading="lazy"
            />
          </span>
          <div className="min-w-0 flex-1">
            <Link
              to={`/movies/${first.movie.slug}`}
              className="block truncate text-sm font-semibold hover:text-primary"
            >
              {first.movie.title}
            </Link>
            <p className="truncate text-xs text-faint-foreground">
              {first.cinema.name}, {formatDate(first.startAt)}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[first, ...rest].map((showtime) => (
                <TimeChip key={showtime.id} showtime={showtime} />
              ))}
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function TimeChip({ showtime }: { showtime: ChatShowtime }) {
  const { t } = useTranslation('public');
  const { id, startAt, movie, version, salesOpenAt } = showtime;
  const time = formatTime(startAt);
  const format = `${version.dimension} ${version.experience}`;
  const chip = 'flex items-baseline gap-1.5 rounded-lg border px-2.5 py-1 text-sm font-bold';
  const state = saleState(showtime);

  if (state === 'upcoming') {
    return (
      <span className={`${chip} border-white/10 text-body-foreground`}>
        {time}
        <span className="text-[10px] font-medium text-faint-foreground">
          {salesOpenAt
            ? t('Opens {{dateTime}}', { dateTime: formatDateMinute(salesOpenAt) })
            : t('Not on sale yet')}
        </span>
      </span>
    );
  }
  if (state === 'closed') {
    return (
      <span className={`${chip} border-white/5 text-faint-foreground line-through`}>
        {time}
        <span className="sr-only">{t('not available')}</span>
      </span>
    );
  }
  return (
    <Link
      to={`/showtimes/${id}/seats`}
      aria-label={t('Book {{movie}} at {{time}}, {{format}}', {
        movie: movie.title,
        time,
        format,
      })}
      className={`${chip} border-primary/40 bg-primary/10 text-primary transition-colors hover:bg-primary hover:text-primary-foreground`}
    >
      {time}
      <span className="text-[10px] font-medium opacity-70">{format}</span>
    </Link>
  );
}

type Group = [ChatShowtime, ...ChatShowtime[]];

/** One card per movie, cinema and day, with a chip for each time. */
function groupByScreening(showtimes: ChatShowtime[]): Group[] {
  const groups = new Map<string, Group>();
  for (const showtime of showtimes) {
    const key = [showtime.movie.id, showtime.cinema.id, formatDate(showtime.startAt)].join();
    const group = groups.get(key);
    if (group) group.push(showtime);
    else groups.set(key, [showtime]);
  }
  return [...groups.values()];
}
