import { localDeadline, serverTime } from '@/lib/server-time';
import { DIMENSIONS, EXPERIENCES } from '@repo/contracts';
import { CalendarDays, Loader2, MapPin } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useListCatalogCinemas } from '@/api/generated/endpoints/cinemas/cinemas';
import type { ShowtimePublic } from '@/api/generated/model';
import { getErrorMessage } from '@/api/errors';
import { AgeBadge, isAgeRating, MoviePoster } from '@/components/movie';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { getAppLanguage, type AppLanguage } from '@/i18n';
import { cn } from '@/lib/cn';
import { formatDate, formatScreeningVersion, formatTime } from '@/lib/format';
import {
  businessToday,
  dayTabs,
  parseScreeningParams,
  serializeScreeningParams,
  TIME_PRESETS,
  type ScreeningFilters,
  type TimePreset,
} from './screening-selector.search';
import { useScreeningShowtimes } from './screening-selector.query';
import { nextSaleBoundary, saleState } from './screening-selector.sale';

export type ScreeningSelectorProps = {
  /** Movie context (movie detail page). Shows a cinema filter and groups by cinema. */
  movieId?: string;
  /** Cinema context (cinema detail #139). Hides the cinema filter and groups by movie. */
  cinemaId?: string;
  /** Show the time-of-day preset filter (chain-wide schedule page). */
  timeFilter?: boolean;
  /** First selectable business date (YYYY-MM-DD); defaults to today's Vietnam business date. Clamped to >= today. */
  startDate?: string;
  /** Number of day tabs, default 7. */
  days?: number;
  className?: string;
};

const weekdayByLocale: Record<AppLanguage, Intl.DateTimeFormat> = {
  vi: new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
  }),
  en: new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
  }),
};

function dayParts(date: string, today: string, todayLabel: string) {
  const shortDate = `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  const top =
    date === today
      ? todayLabel
      : weekdayByLocale[getAppLanguage()].format(new Date(`${date}T12:00:00+07:00`));
  return { top, shortDate };
}

type Group = {
  id: string;
  title: string;
  subtitle?: string;
  movie?: ShowtimePublic['movie'];
  versions: { id: string; label: string; cinema?: string; times: ShowtimePublic[] }[];
};

type Grouping = { by: 'cinema' } | { by: 'movie'; chain?: boolean; cinemaInLabel?: boolean };

/**
 * `by:'cinema'` is the movie context: one section per cinema.
 * `by:'movie'` is the cinema context or chain-wide mode; in chain mode sub-rows are keyed by
 * cinema+version so cinemas never mix and labels include the cinema unless a cinema
 * filter is already applied (`cinemaInLabel` off).
 */
function groupShowtimes(items: ShowtimePublic[], grouping: Grouping): Group[] {
  const byCinema = grouping.by === 'cinema';
  const chain = grouping.by === 'movie' && grouping.chain === true;
  const groups = new Map<string, Group>();
  for (const item of items) {
    const key = byCinema ? item.cinema.id : item.movie.id;
    let group = groups.get(key);
    if (!group) {
      group = byCinema
        ? { id: key, title: item.cinema.name, subtitle: item.cinema.province, versions: [] }
        : { id: key, title: item.movie.title, movie: item.movie, versions: [] };
      groups.set(key, group);
    }
    const versionId = chain ? `${item.cinema.id}:${item.version.id}` : item.version.id;
    let version = group.versions.find((v) => v.id === versionId);
    if (!version) {
      const format = formatScreeningVersion(item.version);
      version = {
        id: versionId,
        label: chain && grouping.cinemaInLabel ? `${item.cinema.name}, ${format}` : format,
        cinema: chain ? item.cinema.name : undefined,
        times: [],
      };
      group.versions.push(version);
    }
    version.times.push(item);
  }
  return [...groups.values()];
}

function TimeButton({
  showtime,
  context,
  now,
  fetchedAt,
}: {
  showtime: ShowtimePublic;
  context: string;
  now: number;
  fetchedAt: number;
}) {
  const { t } = useTranslation(['public', 'common']);
  const time = formatTime(showtime.startAt);
  const label = formatScreeningVersion(showtime.version);
  const state = saleState(showtime, now, fetchedAt);
  if (state === 'on-sale') {
    return (
      <Link
        to={`/showtimes/${showtime.id}/seats`}
        aria-label={t('Book {{time}}, {{room}}, {{format}} at {{context}}', {
          time,
          room: showtime.room.name,
          format: label,
          context,
        })}
        className="flex min-w-28 flex-col items-start gap-0.5 rounded-xl border border-white/10 bg-surface-2 px-4 py-2.5 transition-colors hover:border-primary/70 hover:bg-primary/10"
      >
        <span className="text-lg font-bold leading-tight">{time}</span>
        <span className="text-xs text-muted-foreground">{showtime.room.name}</span>
      </Link>
    );
  }
  return (
    <span
      aria-disabled="true"
      className="flex min-w-28 flex-col items-start gap-0.5 rounded-xl border border-white/10 bg-surface-2 px-4 py-2.5 opacity-50"
    >
      <span className="text-lg font-bold leading-tight">{time}</span>
      <span className="text-xs text-muted-foreground">
        {state === 'opens-later'
          ? t('Opens {{date}} {{time}}', {
              date: formatDate(showtime.salesOpenAt!),
              time: formatTime(showtime.salesOpenAt!),
            })
          : state === 'opening'
            ? t('Opening…')
            : t('Sales closed')}
      </span>
    </span>
  );
}

/**
 * Day tabs + cinema/format filters + grouped showtime buttons. Usage:
 * `<ScreeningSelector movieId={movie.id} />` or `<ScreeningSelector cinemaId={cinema.id} />`.
 */
export function ScreeningSelector({
  movieId,
  cinemaId,
  timeFilter = false,
  startDate,
  days = 7,
  className,
}: ScreeningSelectorProps) {
  const { t, i18n } = useTranslation(['public', 'common']);
  const [searchParams, setSearchParams] = useSearchParams();
  const today = businessToday();
  const firstDate = startDate && startDate > today ? startDate : today;
  const tabs = useMemo(() => dayTabs(firstDate, days), [firstDate, days]);
  const filters = parseScreeningParams(searchParams, tabs, {
    cinemaFilter: !cinemaId,
    formatFilter: !movieId,
    timeFilter,
  });
  const date = filters.date ?? tabs[0];

  const update = (patch: Partial<ScreeningFilters>) => {
    setSearchParams(serializeScreeningParams({ ...filters, ...patch }, searchParams));
  };

  const showtimes = useScreeningShowtimes({ movieId, cinemaId, showDate: date }, filters);
  const cinemas = useListCatalogCinemas({ page: 1, limit: 100 }, { query: { enabled: !cinemaId } });

  const items = useMemo(
    () => showtimes.data?.pages.flatMap((page) => page.data) ?? [],
    [showtimes.data],
  );
  const [localNow, setNow] = useState(() => Date.now());
  const dataUpdatedAt = showtimes.dataUpdatedAt;
  const sample = { data: showtimes.data?.pages.at(-1), dataUpdatedAt };
  const fetchedAt = serverTime(sample, dataUpdatedAt);
  const now = serverTime(sample, localNow);
  const boundary = nextSaleBoundary(items, now);
  const refreshAt = boundary === undefined ? undefined : localDeadline(sample, boundary);

  // Refetch (and re-render) just after the nearest sale window boundary.
  useEffect(() => {
    if (refreshAt === undefined) return;
    const timer = setTimeout(
      () => {
        setNow(Date.now());
        void showtimes.refetch();
      },
      Math.min(Math.max(0, refreshAt - Date.now()), 86_400_000),
    );
    return () => clearTimeout(timer);
  }, [refreshAt, localNow, showtimes]);

  // Revalidate when the tab becomes visible again (focus refetch is off globally).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      const missed = nextSaleBoundary(items, fetchedAt);
      const elapsed = Math.max(0, Date.now() - dataUpdatedAt);
      if (elapsed > 30_000 || (missed !== undefined && missed <= fetchedAt + elapsed)) {
        void showtimes.refetch();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [items, fetchedAt, showtimes, dataUpdatedAt]);

  const chainMode = !movieId && !cinemaId;
  const cinemaInLabel = !filters.cinema;
  const activeLanguage = i18n.language;
  const groups = useMemo(
    () =>
      groupShowtimes(
        items,
        movieId ? { by: 'cinema' } : { by: 'movie', chain: chainMode, cinemaInLabel },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- activeLanguage triggers formatScreeningVersion refresh
    [items, movieId, chainMode, cinemaInLabel, activeLanguage],
  );
  const hasFilters = Boolean(
    (!cinemaId && filters.cinema) || filters.dimension || filters.experience || filters.time,
  );
  const clearFilters = () =>
    setSearchParams(serializeScreeningParams({ date: filters.date }, searchParams));

  const filterCount = (cinemaId ? 0 : 1) + 2 + (timeFilter ? 1 : 0);

  return (
    <div className={cn('flex flex-col gap-6', className)}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2.5">
          <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            <CalendarDays className="size-3.5 text-primary" aria-hidden="true" />
            {t('1. Select date')}
          </span>
          <div
            role="group"
            aria-label={t('Show dates')}
            className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-0.5"
          >
            {tabs.map((tab) => {
              const { top, shortDate } = dayParts(tab, today, t('Today'));
              const active = tab === date;
              return (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={active}
                  onClick={() => update({ date: tab === firstDate ? undefined : tab })}
                  className={cn(
                    'flex min-w-20 shrink-0 flex-col items-start justify-center rounded-xl border px-4 py-2.5 text-left transition-colors',
                    active
                      ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                      : 'border-white/10 bg-surface-2 text-muted-foreground hover:border-white/25 hover:text-foreground',
                  )}
                >
                  <span
                    className={cn(
                      'text-xs font-medium leading-tight',
                      active ? 'text-primary-foreground/80' : 'text-muted-foreground',
                    )}
                  >
                    {top}
                  </span>{' '}
                  <span
                    className={cn(
                      'mt-0.5 text-sm font-bold leading-tight tabular-nums',
                      active ? 'text-primary-foreground' : 'text-foreground',
                    )}
                  >
                    {shortDate}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {movieId ? (
          <div className="flex flex-col gap-2.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              <MapPin className="size-3.5 text-primary" aria-hidden="true" />
              {t('2. Select cinema & showtimes')}
            </span>
            {(cinemas.data?.data ?? []).length > 0 && (
              <div
                role="group"
                aria-label={t('Cinemas', { ns: 'common' })}
                className="-mx-1 flex gap-2.5 overflow-x-auto px-1 pb-0.5"
              >
                {(cinemas.data?.data ?? []).map((c) => {
                  const active = filters.cinema === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => update({ cinema: active ? undefined : c.id })}
                      className={cn(
                        'flex min-w-44 shrink-0 flex-col items-start justify-center rounded-xl border px-4 py-2.5 text-left transition-colors',
                        active
                          ? 'border-primary/80 bg-surface-2 text-foreground'
                          : 'border-white/10 bg-surface-2/60 text-muted-foreground hover:border-white/25 hover:text-foreground',
                      )}
                    >
                      <span className="text-sm font-semibold leading-tight">{c.name}</span>
                      {c.province && (
                        <span className="mt-0.5 text-xs text-muted-foreground">{c.province}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              {t('2. Filter screenings')}
            </span>
            <div
              className={cn(
                'grid grid-cols-1 gap-3 sm:grid-cols-2',
                filterCount === 3 && 'sm:grid-cols-3',
                filterCount === 4 && 'sm:grid-cols-4',
              )}
            >
              {!cinemaId && (
                <Select
                  value={filters.cinema ?? 'all'}
                  onValueChange={(v) => update({ cinema: v === 'all' ? undefined : v })}
                >
                  <SelectTrigger aria-label={t('Cinema')} className="w-full">
                    <SelectValue placeholder={t('All cinemas')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('All cinemas')}</SelectItem>
                    {(cinemas.data?.data ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Select
                value={filters.dimension ?? 'all'}
                onValueChange={(v) =>
                  update({
                    dimension: v === 'all' ? undefined : (v as ScreeningFilters['dimension']),
                  })
                }
              >
                <SelectTrigger aria-label={t('Dimension')} className="w-full">
                  <SelectValue placeholder={t('All dimensions')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('All dimensions')}</SelectItem>
                  {DIMENSIONS.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={filters.experience ?? 'all'}
                onValueChange={(v) =>
                  update({
                    experience: v === 'all' ? undefined : (v as ScreeningFilters['experience']),
                  })
                }
              >
                <SelectTrigger aria-label={t('Experience')} className="w-full">
                  <SelectValue placeholder={t('All experiences')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('All experiences')}</SelectItem>
                  {EXPERIENCES.map((e) => (
                    <SelectItem key={e} value={e}>
                      {e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {timeFilter && (
                <Select
                  value={filters.time ?? 'all'}
                  onValueChange={(v) =>
                    update({ time: v === 'all' ? undefined : (v as TimePreset) })
                  }
                >
                  <SelectTrigger aria-label={t('Time')} className="w-full">
                    <SelectValue placeholder={t('Any time')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('Any time')}</SelectItem>
                    {Object.entries(TIME_PRESETS).map(([value, preset]) => (
                      <SelectItem key={value} value={value}>
                        {/* i18n-dynamic */}
                        {t(preset.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>
        )}
      </div>

      {!cinemaId && cinemas.isError && (
        <div className="flex items-center gap-3">
          <Alert variant="error">
            <AlertDescription className="text-error">
              {t("Couldn't load cinemas.")}
            </AlertDescription>
          </Alert>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => cinemas.refetch()}
            disabled={cinemas.isFetching}
          >
            {cinemas.isFetching && <Loader2 className="animate-spin" aria-hidden />}
            {t('Retry')}
          </Button>
        </div>
      )}

      {showtimes.isPending ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          {Array.from({ length: 2 }).map((_, i) => (
            <Skeleton key={i} className="h-36 w-full rounded-xl" />
          ))}
        </div>
      ) : showtimes.isError && items.length === 0 ? (
        <div className="flex flex-col items-center gap-3">
          <Alert variant="error">
            <AlertDescription className="text-error">
              {getErrorMessage(showtimes.error)}
            </AlertDescription>
          </Alert>
          <Button
            variant="secondary"
            onClick={() => showtimes.refetch()}
            disabled={showtimes.isFetching}
          >
            {showtimes.isFetching && <Loader2 className="animate-spin" aria-hidden />}
            {t('Try again')}
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <CalendarDays className="size-8 text-muted-foreground" aria-hidden />
          <p className="text-muted-foreground">{t('No showtimes on this date.')}</p>
          {hasFilters && (
            <Button variant="secondary" onClick={clearFilters}>
              {t('Clear filters')}
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {showtimes.isError && (
            <div className="flex items-center gap-3">
              <Alert variant="error">
                <AlertDescription className="text-error">
                  {showtimes.isFetchNextPageError
                    ? t("Couldn't load more showtimes.")
                    : t("Couldn't refresh showtimes. Some times may be out of date.")}
                </AlertDescription>
              </Alert>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  showtimes.isFetchNextPageError ? showtimes.fetchNextPage() : showtimes.refetch()
                }
                disabled={showtimes.isFetching}
              >
                {showtimes.isFetching && <Loader2 className="animate-spin" aria-hidden />}
                {t('Retry')}
              </Button>
            </div>
          )}
          {groups.map((group) => (
            <section
              key={group.id}
              aria-label={group.title}
              className="flex flex-col gap-4 rounded-xl border border-white/10 bg-surface p-5"
            >
              <div className="flex items-center gap-4">
                {group.movie && (
                  <MoviePoster
                    src={group.movie.posterUrl}
                    alt={group.movie.title}
                    width={48}
                    height={72}
                    className="w-12 shrink-0 overflow-hidden rounded-md"
                  />
                )}
                <div className="flex flex-col gap-1">
                  {group.movie ? (
                    <Link
                      to={`/movies/${group.movie.slug}`}
                      className="font-semibold hover:underline"
                    >
                      {group.title}
                    </Link>
                  ) : (
                    <h3 className="font-semibold">{group.title}</h3>
                  )}
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    {group.movie && isAgeRating(group.movie.ageRating) && (
                      <AgeBadge rating={group.movie.ageRating} />
                    )}
                    {group.movie?.durationMinutes != null &&
                      t('{{minutes}} min', { minutes: group.movie.durationMinutes })}
                    {group.subtitle}
                  </div>
                </div>
              </div>
              {group.versions.map((version) => (
                <div key={version.id} className="flex flex-col gap-2">
                  <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {version.label}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {version.times.map((s) => (
                      <TimeButton
                        key={s.id}
                        showtime={s}
                        context={version.cinema ? `${group.title}, ${version.cinema}` : group.title}
                        now={now}
                        fetchedAt={fetchedAt}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}
          {showtimes.hasNextPage && (
            <Button
              variant="secondary"
              className="self-center"
              onClick={() => showtimes.fetchNextPage()}
              disabled={showtimes.isFetchingNextPage}
            >
              {showtimes.isFetchingNextPage && <Loader2 className="animate-spin" aria-hidden />}
              {t('Load more showtimes')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
