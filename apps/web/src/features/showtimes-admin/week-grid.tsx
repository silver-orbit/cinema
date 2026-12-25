import { useLayoutEffect, useRef, useState } from 'react';
import type { Room, ShowtimeSchedule as Show } from '@/api/generated/model';
import { formatScreeningVersion } from '@/lib/format';
import { formatScreeningDateTime } from './format';
import { DAY, dayStart, slot } from './schedule';
import { toVnTime } from './showtime.schema';

const colors = {
  published: 'border border-emerald-400/50 bg-emerald-400/90 text-emerald-950',
  draft: 'border border-amber-300/60 bg-amber-300/90 text-amber-950',
  unsaved: 'border border-sky-300/60 bg-sky-300/90 text-sky-950',
};

export function WeekGrid({
  days,
  rooms,
  rows,
  pending,
  zoom,
  setZoom,
  filter,
  selected,
  add,
  pick,
}: {
  days: string[];
  rooms: Room[];
  rows: Show[];
  pending: Show[];
  zoom: number;
  setZoom: (zoom: number) => void;
  filter: string;
  selected: Show[];
  add?: (room: Room, start: string) => void;
  pick: (row: Show) => void;
}) {
  const [hover, setHover] = useState('');
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const gutter = useRef<HTMLSpanElement>(null);
  const target = useRef<number | null>(null);
  const week = days[0];
  const previous = useRef({ width: 0, week });
  function center(fraction: number) {
    const el = viewport.current!;
    const label = gutter.current!.offsetWidth;
    el.scrollLeft = fraction * (track.current!.offsetWidth - label) - (el.clientWidth - label) / 2;
  }
  useLayoutEffect(() => {
    const el = viewport.current!;
    const label = gutter.current!.offsetWidth;
    const width = track.current!.offsetWidth - label;
    const old = previous.current;
    if (zoom === 1 || old.week !== week) el.scrollLeft = 0;
    else if (target.current !== null) center(target.current);
    else if (old.width && el.scrollLeft > 0)
      center((el.scrollLeft + (el.clientWidth - label) / 2) / old.width);
    target.current = null;
    previous.current = { width, week };
  }, [zoom, week]);
  const start = dayStart(days[0]);
  const percent = (value: string) => (100 * (Date.parse(value) - start)) / (7 * DAY);
  const ticks = zoom >= 16 ? 24 : zoom >= 8 ? 12 : zoom >= 4 ? 8 : zoom >= 2 ? 4 : 1;
  const visible = [...rows, ...pending].filter(
    (s) => s.status !== 'cancelled' && percent(s.endAt) > 0 && percent(s.startAt) < 100,
  );
  const status = (s: Show) =>
    pending.includes(s) ? 'unsaved' : s.status === 'published' ? 'published' : 'draft';
  const describe = (s: Show) =>
    `${s.movie.title} · ${formatScreeningVersion(s.version)} · ${s.room.name} · ${formatScreeningDateTime(s.startAt)} – ${toVnTime(s.endAt)} · ${status(s)} · Cleanup until ${toVnTime(s.blockedUntil)}`;
  const active = visible.find((s) => s.id === hover);
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-panel">
      <div className="flex flex-wrap items-center gap-4 border-b border-border/70 px-3 py-1.5 text-[11px]">
        {Object.entries(colors).map(([name, color]) => (
          <span key={name} className="flex items-center gap-1.5 font-medium capitalize">
            <span className={`size-2.5 rounded-sm ${color}`} />
            {name}
          </span>
        ))}
        <span className="ml-auto text-muted-foreground">Vietnam time · 05:00 to 05:00</span>
      </div>
      <div
        ref={viewport}
        className="max-h-[max(16rem,calc(100dvh-21rem))] overflow-auto border-b border-border"
        role="region"
        aria-label="Screenings by room"
        tabIndex={0}
      >
        <div
          ref={track}
          style={{ width: `${zoom * 100}%`, minWidth: zoom === 1 ? '100%' : `${zoom * 640}px` }}
        >
          <div className="sticky top-0 z-20 flex border-b border-border bg-panel/95 text-center text-[11px] font-semibold backdrop-blur">
            <span
              ref={gutter}
              className="sticky left-0 z-10 flex w-24 shrink-0 items-center bg-panel px-2.5 py-2 text-left sm:w-36 sm:px-3"
            >
              Room
            </span>
            {days.map((date, i) => (
              <div key={date} className="min-w-0 flex-1 border-l border-border/80 py-1.5">
                <button
                  type="button"
                  aria-label={`Zoom to ${date}`}
                  className="w-full rounded px-1 hover:text-primary hover:underline focus-visible:ring-2"
                  onClick={() => {
                    const fraction = (i + 0.5) / 7;
                    if (zoom >= 8) center(fraction);
                    else {
                      target.current = fraction;
                      setZoom(8);
                    }
                  }}
                >
                  <span className="hidden sm:inline">
                    {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]}{' '}
                  </span>
                  {date.slice(-2)}
                  <span className="ml-1.5 hidden text-[10px] font-normal text-muted-foreground lg:inline">
                    {visible.filter((s) => s.showDate === date).length}
                  </span>
                </button>
                {zoom > 1 && (
                  <div className="mt-0.5 flex text-[10px] font-normal text-muted-foreground">
                    {Array.from({ length: ticks }, (_, j) => (
                      <span className="flex-1 truncate text-left" key={j}>
                        {toVnTime(slot(date, j / ticks))}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          {rooms.map((room) => (
            <div
              key={room.id}
              className="flex border-t border-border/70 first:border-t-0"
              style={{ minHeight: '2.75rem' }}
            >
              <div className="sticky left-0 z-10 flex w-24 shrink-0 flex-col justify-center break-words bg-panel px-2.5 py-1 text-xs font-medium sm:w-36 sm:px-3">
                <span className="truncate">{room.name}</span>
                <span className="truncate text-[10px] font-normal text-muted-foreground">
                  {room.experiences.join(' / ')}
                  {room.supports3D ? ' · 3D' : ''}
                </span>
              </div>
              <div className="relative flex min-w-0 flex-1 overflow-hidden">
                {days.map((date) => (
                  <button
                    key={date}
                    type="button"
                    disabled={!add}
                    aria-label={`Add in ${room.name} on ${date}`}
                    style={{
                      backgroundImage: `linear-gradient(to right, rgb(128 128 128 / 12%) 1px, transparent 1px)`,
                      backgroundSize: `${100 / ticks}% 100%`,
                    }}
                    className="min-w-0 flex-1 border-l border-border/70 odd:bg-white/[.02] enabled:cursor-crosshair enabled:hover:bg-sky-400/10 focus-visible:ring-2 focus-visible:ring-inset"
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
                ))}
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
                        className={`absolute inset-y-[14%] min-w-px overflow-hidden rounded-md text-left text-[11px] font-semibold leading-tight shadow-sm ring-offset-1 ring-offset-black hover:z-[1] hover:ring-2 focus-visible:ring-2 ${colors[status(s)]} ${chosen ? 'ring-2 ring-white' : ''} ${filter && s.movieId !== filter ? 'opacity-25' : ''}`}
                      >
                        {width * zoom > 5 && (
                          <span className="block truncate px-1.5 py-0.5">
                            {toVnTime(s.startAt)}
                            {width * zoom > 13 && ` - ${toVnTime(s.endAt)}`}
                            <span className="block truncate font-medium">{s.movie.title}</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </div>
      <p className="min-h-9 px-3 py-2 text-[11px] leading-4 text-muted-foreground">
        {active
          ? describe(active)
          : add
            ? 'Click an open slot to add a screening. Use the exact time field for finer control.'
            : 'Select a day to zoom in. Focus or tap a screening for details.'}
      </p>
    </div>
  );
}
