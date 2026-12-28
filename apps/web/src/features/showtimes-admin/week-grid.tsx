import { Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Room, ShowtimeSchedule as Show } from '@/api/generated/model';
import { businessToday } from '@/features/showtimes/screening-selector/screening-selector.search';
import { tKey } from '@/i18n';
import { formatScreeningVersion } from '@/lib/format';
import { formatScreeningDateTime } from './format';
import { DAY, dayStart, slot } from './schedule';
import { STATE_NAMES } from './showtime-actions';
import { toVnTime } from './showtime.schema';

export type TimelineMode = 'day' | '3days' | 'week';

const colors = {
  published: 'border border-emerald-400/50 bg-emerald-500/85 text-emerald-950',
  draft: 'border border-amber-300/60 bg-amber-300/85 text-amber-950',
  unsaved: 'border border-sky-300/60 bg-sky-300/85 text-sky-950',
};

const STATES = ['published', 'draft', 'unsaved'] as const;

const WEEKDAYS = [
  tKey('Sun', 'admin'),
  tKey('Mon', 'admin'),
  tKey('Tue', 'admin'),
  tKey('Wed', 'admin'),
  tKey('Thu', 'admin'),
  tKey('Fri', 'admin'),
  tKey('Sat', 'admin'),
] as const;
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

export function WeekGrid({
  days,
  rooms,
  rows,
  pending,
  mode,
  setMode,
  onSelectDay,
  filter,
  selected,
  add,
  pick,
}: {
  days: string[];
  rooms: Room[];
  rows: Show[];
  pending: Show[];
  mode: TimelineMode;
  setMode: (mode: TimelineMode) => void;
  onSelectDay: (date: string) => void;
  filter: string;
  selected: Show[];
  add?: (room: Room, start: string) => void;
  pick: (row: Show) => void;
}) {
  const { t } = useTranslation('admin');
  const [hover, setHover] = useState('');
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded]);

  const today = businessToday();
  const spanDays = days.length;
  const start = dayStart(days[0]);
  const percent = (value: string) => (100 * (Date.parse(value) - start)) / (spanDays * DAY);
  const ticks = mode === 'day' ? 12 : mode === '3days' ? 4 : 1;
  const visible = [...rows, ...pending].filter(
    (s) => s.status !== 'cancelled' && percent(s.endAt) > 0 && percent(s.startAt) < 100,
  );
  const status = (s: Show) =>
    pending.includes(s) ? 'unsaved' : s.status === 'published' ? 'published' : 'draft';
  const describe = (s: Show) =>
    t(
      '{{title}}, {{version}}, {{name}}, {{startAt}} – {{endAt}}, {{status}}, cleanup until {{blockedUntil}}',
      {
        title: s.movie.title,
        version: formatScreeningVersion(s.version),
        name: s.room.name,
        startAt: formatScreeningDateTime(s.startAt),
        endAt: toVnTime(s.endAt),
        status: t(STATE_NAMES[status(s)]),
        blockedUntil: toVnTime(s.blockedUntil),
      },
    );
  const active = visible.find((s) => s.id === hover);

  return (
    <>
      {expanded && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs"
          onClick={() => setExpanded(false)}
        />
      )}
      <div
        className={
          expanded
            ? 'fixed inset-x-4 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-border bg-panel shadow-2xl'
            : 'overflow-hidden rounded-xl border border-border bg-panel'
        }
      >
        <div className="flex flex-wrap items-center gap-3 border-b border-border/70 px-3 py-2 text-[11px]">
          {STATES.map((name) => (
            <span key={name} className="flex items-center gap-1.5 font-medium">
              <span className={`size-2.5 rounded-sm ${colors[name]}`} />
              <span className="inline-block first-letter:uppercase">{t(STATE_NAMES[name])}</span>
            </span>
          ))}
          <div className="ml-auto flex items-center gap-1.5">
            <div
              role="group"
              aria-label={t('Timeline range')}
              className="inline-flex h-7 items-center rounded-md border border-border bg-background/60 p-0.5 text-[11px]"
            >
              {(
                [
                  { label: t('Day'), value: 'day' },
                  { label: t('3 Days'), value: '3days' },
                  { label: t('Week'), value: 'week' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={mode === preset.value}
                  onClick={() => setMode(preset.value)}
                  className={`h-full rounded px-2.5 font-medium transition-colors ${
                    mode === preset.value
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label={expanded ? t('Exit full screen') : t('Expand timeline')}
              title={expanded ? t('Exit full screen (Esc)') : t('Expand timeline')}
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-background/60 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2"
            >
              {expanded ? (
                <Minimize2 className="size-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="size-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
        <div
          className={
            expanded
              ? 'min-h-0 flex-1 overflow-auto border-b border-border'
              : 'max-h-[max(16rem,calc(100dvh-21rem))] overflow-auto border-b border-border'
          }
          role="region"
          aria-label={t('Screenings by room')}
          tabIndex={0}
        >
          <div className="min-w-[640px] w-full">
            <div className="sticky top-0 z-20 flex border-b border-border bg-panel/95 text-center text-[11px] font-semibold backdrop-blur">
              <span className="sticky left-0 z-10 flex w-28 shrink-0 items-center border-r border-border bg-panel px-3 py-2 text-left text-muted-foreground sm:w-40">
                {t('Room')}
              </span>
              {days.map((date) => {
                const isToday = mode !== 'day' && date === today;
                return (
                  <div
                    key={date}
                    className={`min-w-0 flex-1 border-l border-border/70 py-1.5 ${
                      isToday ? 'bg-rose-500/[0.06]' : ''
                    }`}
                  >
                    <button
                      type="button"
                      aria-label={t('View {{date}}', { date })}
                      className={`inline-flex w-full items-center justify-center gap-1.5 rounded px-1 hover:underline focus-visible:ring-2 ${
                        isToday ? 'text-rose-300' : 'hover:text-primary'
                      }`}
                      onClick={() => onSelectDay(date)}
                    >
                      {isToday && (
                        <span
                          aria-hidden="true"
                          className="size-1.5 shrink-0 rounded-full bg-rose-400"
                        />
                      )}
                      <span>
                        <span className="hidden sm:inline">{t(weekdayOf(date))} </span>
                        {date.slice(-2)}
                      </span>
                      <span className="hidden text-[10px] font-normal text-muted-foreground lg:inline">
                        {visible.filter((s) => s.showDate === date).length}
                      </span>
                    </button>
                    {ticks > 1 && (
                      <div className="mt-0.5 flex text-[10px] font-normal text-muted-foreground">
                        {Array.from({ length: ticks }, (_, j) => (
                          <span className="flex-1 truncate px-0.5 text-left" key={j}>
                            {toVnTime(slot(date, j / ticks))}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {rooms.map((room) => (
              <div
                key={room.id}
                className="flex border-t border-border/50 first:border-t-0"
                style={{ height: expanded ? '3.5rem' : '2.5rem' }}
              >
                <div className="sticky left-0 z-10 flex w-28 shrink-0 items-center justify-between gap-1 border-r border-border bg-panel px-3 text-xs font-medium sm:w-40">
                  <span className="truncate">{room.name}</span>
                  <span className="hidden shrink-0 text-[10px] font-normal text-muted-foreground sm:inline">
                    {room.supports3D ? '3D' : room.experiences[0] || ''}
                  </span>
                </div>
                <div className="relative flex min-w-0 flex-1 overflow-hidden">
                  {days.map((date) => {
                    const isToday = mode !== 'day' && date === today;
                    return (
                      <button
                        key={date}
                        type="button"
                        disabled={!add}
                        aria-label={t('Add in {{name}} on {{date}}', { name: room.name, date })}
                        style={{
                          backgroundImage:
                            'linear-gradient(to right, rgb(255 255 255 / 5%) 1px, transparent 1px)',
                          backgroundSize: `${100 / ticks}% 100%`,
                        }}
                        className={`min-w-0 flex-1 border-l border-border/50 enabled:cursor-crosshair enabled:hover:bg-sky-400/10 focus-visible:ring-2 focus-visible:ring-inset ${
                          isToday ? 'bg-rose-500/[0.04]' : ''
                        }`}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          add?.(
                            room,
                            slot(
                              date,
                              e.detail && rect.width ? (e.clientX - rect.left) / rect.width : 0.25,
                            ),
                          );
                        }}
                      />
                    );
                  })}
                  {visible
                    .filter((s) => s.roomId === room.id)
                    .map((s) => {
                      const left = Math.max(0, percent(s.startAt));
                      const width = Math.min(100, percent(s.endAt)) - left;
                      const chosen = selected.some((r) => r.id === s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          title={describe(s)}
                          aria-label={describe(s)}
                          aria-pressed={chosen}
                          onMouseEnter={() => setHover(s.id)}
                          onMouseLeave={() => setHover('')}
                          onFocus={() => setHover(s.id)}
                          onBlur={() => setHover('')}
                          onClick={() => {
                            setHover(s.id);
                            pick(s);
                          }}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          className={`absolute inset-y-[22%] flex min-w-px items-center overflow-hidden rounded text-left text-[11px] font-medium whitespace-nowrap shadow-xs ring-offset-1 ring-offset-black hover:z-[1] hover:ring-2 focus-visible:ring-2 ${mode === 'week' ? '' : 'px-1.5'} ${colors[status(s)]} ${chosen ? 'ring-2 ring-white' : ''} ${filter && s.movieId !== filter ? 'opacity-25' : ''}`}
                        >
                          {mode !== 'week' && (
                            <span className="truncate font-semibold">{s.movie.title}</span>
                          )}
                        </button>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="min-h-9 shrink-0 px-3 py-2 text-[11px] leading-4 text-muted-foreground">
          {active
            ? describe(active)
            : add
              ? t(
                  'Click an open slot to add a screening. Use the exact time field for finer control.',
                )
              : t('Select a day to view its schedule. Focus or tap a screening for details.')}
        </p>
      </div>
    </>
  );
}
