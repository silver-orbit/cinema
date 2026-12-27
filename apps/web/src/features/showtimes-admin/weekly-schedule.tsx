import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { listMovies } from '@/api/generated/endpoints/movies/movies';
import { listMovieVersions } from '@/api/generated/endpoints/movie-versions/movie-versions';
import { listRooms } from '@/api/generated/endpoints/rooms/rooms';
import {
  getListShowtimesQueryKey,
  listShowtimes,
} from '@/api/generated/endpoints/showtimes/showtimes';
import type { Room, ShowtimeSchedule as Show } from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  businessToday,
  dayTabs,
} from '@/features/showtimes/screening-selector/screening-selector.search';
import { formatDate, formatScreeningVersion } from '@/lib/format';
import { BatchReview, SelectionBar, selectStyle } from './batch-review';
import { allPages, conflict, LIMIT, monday, place, shift, supports, type Action } from './schedule';
import { toVnDate, toVnTime, vnLocalToIso } from './showtime.schema';
import { WeekGrid, type TimelineMode } from './week-grid';

export function WeeklySchedule({
  cinema,
  manage,
  complete,
  selected,
  toggle,
  clear,
  pending,
  setPending,
}: {
  cinema: { id: string; name: string };
  manage: boolean;
  complete: () => void;
  selected: Show[];
  toggle: (rows: Show[]) => void;
  clear: () => void;
  pending: Show[];
  setPending: (rows: Show[]) => void;
}) {
  const { t } = useTranslation('admin');
  const [mode, setMode] = useState<TimelineMode>('day');
  const [anchor, setAnchor] = useState(() => businessToday());
  const [highlighted, setHighlighted] = useState('');
  const [adding, setAdding] = useState(false);
  const [movieId, setMovie] = useState('');
  const [versionId, setVersion] = useState('');
  const [preroll, setPreroll] = useState('10');
  const [sales, setSales] = useState('');
  const savedDefaults = useRef<{ preroll: string; sales: string } | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [editing, setEditing] = useState('');
  const [rejected, setRejected] = useState(new Map<string, string>());
  const [roomId, setRoom] = useState('');
  const [date, setDate] = useState(() => businessToday());
  const [time, setTime] = useState('10:00');
  const week = monday(anchor);
  const weekDays = dayTabs(week, 7);
  const span = mode === 'day' ? 1 : mode === '3days' ? 3 : 7;
  const threeDayStart = anchor <= shift(week, 4) ? anchor : shift(week, 4);
  const days = mode === 'week' ? weekDays : mode === '3days' ? dayTabs(threeDayStart, 3) : [anchor];
  const rangeStart = days[0];
  const rangeEnd = days[days.length - 1];
  const cinemaId = cinema.id;
  const schedule = useQuery({
    queryKey: [...getListShowtimesQueryKey(), 'weekly-schedule', cinemaId, week],
    queryFn: async ({ signal }) => {
      // Include adjacent business days for cleanup and screenings spanning 05:00.
      const [rooms, rows] = await Promise.all([
        allPages((page) => listRooms(cinemaId, { limit: 100, page }, { signal })),
        allPages((page) =>
          listShowtimes(
            { cinemaId, from: shift(week, -1), to: shift(week, 7), page, limit: 100 },
            { signal },
          ),
        ),
      ]);
      if (
        rooms.some((r) => r.cinemaId !== cinemaId) ||
        rows.some((s) => s.cinemaId !== cinemaId || !rooms.some((r) => r.id === s.roomId))
      )
        throw new Error('Incomplete room inventory.');
      return { rooms, rows };
    },
    retry: false,
  });
  const movies = useQuery({
    queryKey: ['schedule-movies'],
    enabled: adding,
    queryFn: () => allPages((page) => listMovies({ page, status: 'published', limit: 100 })),
  });
  const versions = useQuery({
    queryKey: ['schedule-versions', movieId],
    enabled: adding && !!movieId,
    queryFn: () =>
      allPages((page) => listMovieVersions(movieId, { page, status: 'active', limit: 100 })),
  });
  const movie = movies.data?.find((m) => m.id === movieId);
  const version = versions.data?.find((v) => v.id === versionId);
  const rooms = schedule.data?.rooms ?? [];
  const rows = (schedule.data?.rows ?? []).filter(
    (s) => s.cinemaId === cinemaId && s.showDate >= shift(week, -1) && s.showDate <= shift(week, 7),
  );
  const weekly = rows.filter((s) => days.includes(s.showDate) && s.status !== 'cancelled');
  const options = new Map(
    [...rows, ...pending]
      .filter((s) => s.status !== 'cancelled' && weekDays.includes(s.showDate))
      .map((s) => [s.movieId, s.movie.title]),
  );
  const filter = options.has(highlighted) ? highlighted : '';
  const ready = schedule.isSuccess && !schedule.isFetching;
  const original = pending.find((s) => s.id === editing);
  const canPlace = !!(original || (movie?.durationMinutes && version));
  const today = businessToday();
  const back = shift(rangeStart, -span);
  // Three days never cross into another week, so stop at Monday before leaving it.
  const prevTarget = back < week && rangeStart > week ? week : back;
  const nextTarget = shift(rangeEnd, 1);
  const prevBlocked = !!pending.length && monday(prevTarget) !== week;
  const nextBlocked = !!pending.length && monday(nextTarget) !== week;
  function move(next: string) {
    if (pending.length && monday(next) !== week) return;
    setAnchor(next);
    setDate(next);
    if (monday(next) !== week) {
      setHighlighted('');
      clear();
    }
  }
  function stopEditing() {
    setEditing('');
    if (!savedDefaults.current) return;
    setPreroll(savedDefaults.current.preroll);
    setSales(savedDefaults.current.sales);
    savedDefaults.current = null;
  }
  function add(room: Room, startAt: string) {
    if (!ready || !manage || !adding) return;
    if (!original && pending.length >= LIMIT)
      return toast.error(t('Review up to 100 screenings at once.'));
    if (!startAt || !weekDays.includes(businessToday(new Date(startAt))))
      return toast.error(t('Choose a time within the business week.'));
    if (!preroll || !Number.isInteger(+preroll) || +preroll < 0 || +preroll > 30)
      return toast.error(t('Preroll must be 0 to 30 whole minutes.'));
    const stamp = new Date().toISOString();
    const base =
      original ??
      (movie?.durationMinutes && version
        ? {
            id: crypto.randomUUID(),
            cinema: { id: cinemaId, name: cinema.name },
            cinemaId,
            movie,
            movieId,
            version,
            movieVersionId: version.id,
            durationMinutes: movie.durationMinutes,
            status: 'draft' as const,
            phase: 'draft' as const,
            isOnSale: false,
            publishedAt: null,
            cancelledAt: null,
            cancelNote: null,
            cancelReason: null,
            createdAt: stamp,
            updatedAt: stamp,
          }
        : null);
    if (!base) return toast.error(t('Choose a movie with a runtime and an active version.'));
    if (!supports(room, base.version))
      return toast.error(t('Room unavailable or incompatible with this format.'));
    const row = place(
      { ...base, prerollMinutes: +preroll, salesOpenAt: sales ? `${sales}:00+07:00` : null },
      room,
      startAt,
    );
    const issue = conflict(row, [...rows, ...pending]);
    if (issue) return toast.error(issue);
    setPending(original ? pending.map((s) => (s.id === original.id ? row : s)) : [...pending, row]);
    setRoom(room.id);
    setTime(toVnTime(startAt));
    setDate(toVnDate(startAt));
    if (original) {
      clearRejected([original]);
      stopEditing();
    }
  }
  function clearRejected(resolved: Show[]) {
    const next = new Map(rejected);
    for (const s of resolved) next.delete(s.id);
    setRejected(next);
  }
  function edit(s: Show) {
    if (!editing) savedDefaults.current = { preroll, sales };
    setAdding(true);
    setEditing(s.id);
    setRoom(s.roomId);
    setTime(toVnTime(s.startAt));
    setDate(toVnDate(s.startAt));
    setPreroll(String(s.prerollMinutes));
    setSales(s.salesOpenAt ? `${toVnDate(s.salesOpenAt)}T${toVnTime(s.salesOpenAt)}` : '');
  }
  function remove(removed: Show[]) {
    if (removed.some((s) => s.id === editing)) stopEditing();
    clearRejected(removed);
    setPending(pending.filter((s) => !removed.some((r) => r.id === s.id)));
  }
  const room = rooms.find((r) => r.id === roomId);
  const label = 'grid min-w-0 gap-1 text-xs text-muted-foreground';
  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="outline"
            size="icon"
            className="size-9"
            aria-label={
              mode === 'day'
                ? t('Previous day')
                : mode === '3days'
                  ? t('Previous 3 days')
                  : t('Previous week')
            }
            disabled={prevBlocked}
            onClick={() => move(prevTarget)}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <strong className="text-sm whitespace-nowrap tabular-nums">
            {mode === 'day'
              ? formatDate(rangeStart)
              : `${formatDate(rangeStart)} – ${formatDate(rangeEnd)}`}
          </strong>
          <Button
            variant="outline"
            size="icon"
            className="size-9"
            aria-label={
              mode === 'day' ? t('Next day') : mode === '3days' ? t('Next 3 days') : t('Next week')
            }
            disabled={nextBlocked}
            onClick={() => move(nextTarget)}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={days.includes(today) || (!!pending.length && monday(today) !== week)}
            onClick={() => move(today)}
          >
            {t('Today')}
          </Button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            aria-label={t('Highlight movie')}
            className={`${selectStyle} h-9 max-w-44`}
            value={filter}
            onChange={(e) => {
              setHighlighted(e.target.value);
              clear();
            }}
          >
            <option value="">{t('All movies')}</option>
            {[...options].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          {manage && (
            <Button
              size="sm"
              className="h-9 whitespace-nowrap px-3.5"
              disabled={!ready || !rooms.length}
              onClick={() => {
                setAdding(!adding);
                stopEditing();
              }}
            >
              {adding ? t('Done adding') : t('Add screenings')}
            </Button>
          )}
        </div>
      </div>
      {schedule.isError ? (
        <div role="alert">
          {t('Schedule incomplete. Editing is disabled.')}{' '}
          <Button variant="outline" onClick={() => void schedule.refetch()}>
            {t('Retry')}
          </Button>
        </div>
      ) : !schedule.data ? (
        <p role="status">{t('Loading all rooms and screenings…')}</p>
      ) : !rooms.length ? (
        <p>{t('No rooms in this cinema.')}</p>
      ) : (
        <>
          {adding && manage && (
            <div className="space-y-3 rounded-xl border border-sky-400/30 bg-sky-400/5 p-4">
              {original ? (
                <strong>
                  {t('Editing {{title}}, {{version}}', {
                    title: original.movie.title,
                    version: formatScreeningVersion(original.version),
                  })}
                </strong>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1.2fr_7rem_auto]">
                <label className={label}>
                  {t('Movie')}
                  <select
                    className={`${selectStyle} w-full min-w-0`}
                    disabled={!!original}
                    value={original?.movieId ?? movieId}
                    onChange={(e) => {
                      setMovie(e.target.value);
                      setVersion('');
                    }}
                  >
                    <option value="">{t('Choose a movie')}</option>
                    {movies.data?.map((m) => (
                      <option key={m.id} value={m.id} disabled={!m.durationMinutes}>
                        {m.title} (
                        {m.durationMinutes
                          ? t('{{minutes}} min', { minutes: m.durationMinutes })
                          : t('No runtime')}
                        )
                      </option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  {t('Version')}
                  <select
                    className={`${selectStyle} w-full min-w-0`}
                    disabled={!movieId || !!original}
                    value={original?.movieVersionId ?? versionId}
                    onChange={(e) => setVersion(e.target.value)}
                  >
                    {original ? (
                      <option value={original.movieVersionId}>
                        {formatScreeningVersion(original.version)}
                      </option>
                    ) : (
                      <>
                        <option value="">{t('Choose a version')}</option>
                        {versions.data?.map((v) => (
                          <option key={v.id} value={v.id}>
                            {formatScreeningVersion(v)}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </label>
                <label className={label}>
                  {t('Preroll (min)')}
                  <Input
                    type="number"
                    min={0}
                    max={30}
                    value={preroll}
                    onChange={(e) => setPreroll(e.target.value)}
                  />
                </label>
                <label className={label}>
                  {t('Sales opening (blank: default)')}
                  <Input
                    type="datetime-local"
                    value={sales}
                    onChange={(e) => setSales(e.target.value)}
                  />
                </label>
              </div>
              {(movies.isError || versions.isError) && (
                <p role="alert">{t('Could not load movies or versions. Reopen to retry.')}</p>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <label className={label}>
                  {t('Room')}
                  <select
                    className={`${selectStyle} w-full min-w-0`}
                    value={roomId}
                    onChange={(e) => setRoom(e.target.value)}
                  >
                    <option value="">{t('Choose a room')}</option>
                    {rooms.map((r) => (
                      <option
                        key={r.id}
                        value={r.id}
                        disabled={
                          !!(original?.version ?? version) &&
                          !supports(r, original?.version ?? version!)
                        }
                      >
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  {t('Start date')}
                  <Input
                    type="date"
                    min={week}
                    max={shift(week, 7)}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <label className={label}>
                  {t('Time (VN)')}
                  <Input
                    type="time"
                    step={300}
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                  />
                </label>
                <Button
                  disabled={!room || !canPlace || !date || !time || !ready}
                  onClick={() => room && add(room, vnLocalToIso(date, time))}
                >
                  {original ? t('Apply change') : t('Add at time')}
                </Button>
                {original && (
                  <Button variant="ghost" onClick={stopEditing}>
                    {t('Stop editing')}
                  </Button>
                )}
              </div>
            </div>
          )}
          <WeekGrid
            days={days}
            rooms={rooms}
            rows={rows}
            pending={pending}
            mode={mode}
            setMode={setMode}
            onSelectDay={(selectedDate) => {
              setMode('day');
              setAnchor(selectedDate);
              setDate(selectedDate);
            }}
            filter={filter}
            selected={selected}
            add={ready && manage && adding && canPlace ? add : undefined}
            pick={(s) => {
              if (!manage || !ready) return;
              if (pending.includes(s)) edit(s);
              else toggle([s]);
            }}
          />
          {manage && ready && (
            <SelectionBar
              rows={weekly.filter((s) => !filter || s.movieId === filter)}
              selected={selected}
              toggle={toggle}
              review={setAction}
            />
          )}
        </>
      )}
      {manage && pending.length > 0 && (
        <div className="rounded-xl border border-border bg-panel p-4">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="mr-auto">
              {t('{{pending}} unsaved, {{limit}} max', { pending: pending.length, limit: LIMIT })}
            </strong>
            <ConfirmDialog
              trigger={<Button variant="ghost">{t('Discard all')}</Button>}
              variant="destructive"
              title={t('Discard all unsaved screenings?')}
              description={t('They have not been created and cannot be restored.')}
              confirmLabel={t('Discard all')}
              onConfirm={() => remove(pending)}
            />
            <Button disabled={!ready} onClick={() => setAction('create')}>
              {t('Review')}
            </Button>
          </div>
          <p className="my-2 text-xs text-muted-foreground">
            {t('Create or discard them before switching to another week, cinema or the list.')}
          </p>
          {pending.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center gap-2 border-t border-border py-2 text-sm"
            >
              <strong>{s.movie.title}</strong> {s.room.name}, {formatDate(s.startAt)}{' '}
              {toVnTime(s.startAt)}–{toVnTime(s.endAt)}
              <span className="mr-auto text-xs text-muted-foreground">
                {t('Cleanup until {{blockedUntil}}', { blockedUntil: toVnTime(s.blockedUntil) })}
              </span>
              <Button size="sm" variant="outline" onClick={() => edit(s)}>
                {t('Edit')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => remove([s])}>
                {t('Remove')}
              </Button>
              {rejected.has(s.id) && (
                <p className="w-full text-xs text-error">{rejected.get(s.id)}</p>
              )}
            </div>
          ))}
        </div>
      )}
      {action && manage && (
        <BatchReview
          action={action}
          incomplete={!ready}
          rows={action === 'create' ? pending : selected}
          saved={rows}
          close={() => setAction(null)}
          remove={action === 'create' ? remove : toggle}
          onRejected={action === 'create' ? setRejected : undefined}
          reload={async () => {
            const refreshed = await schedule.refetch({ throwOnError: true });
            return refreshed.data?.rows ?? [];
          }}
          complete={() => {
            if (action === 'create') {
              remove(pending);
              setAdding(false);
            }
            complete();
            setAction(null);
          }}
        />
      )}
    </section>
  );
}
