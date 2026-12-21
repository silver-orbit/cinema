import { useState } from 'react';
import type { Room, ShowtimeSchedule as Show } from '@/api/generated/model';
import { formatScreeningVersion } from '@/lib/format';
import { formatScreeningDateTime } from './format';
import { DAY, dayStart, slot } from './schedule';
import { toVnTime } from './showtime.schema';

const colors = {
  published: 'bg-emerald-400 text-emerald-950',
  draft: 'bg-amber-300 text-amber-950',
  unsaved: 'bg-sky-300 text-sky-950',
};

export function WeekGrid({
  days,
  rooms,
  rows,
  pending,
  zoom,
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
  filter: string;
  selected: Show[];
  add?: (room: Room, start: string) => void;
  pick: (row: Show) => void;
}) {
  const [hover, setHover] = useState('');
  const start = dayStart(days[0]);
  const percent = (value: string) => (100 * (Date.parse(value) - start)) / (7 * DAY);
  const ticks = zoom >= 4 ? 8 : zoom >= 2 ? 4 : 1;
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
      <div className="flex flex-wrap items-center gap-4 px-4 py-3 text-xs">
        {Object.entries(colors).map(([name, color]) => (
          <span key={name} className="flex items-center gap-2 capitalize">
            <span className={`size-2.5 rounded-sm ${color}`} />
            {name}
          </span>
        ))}
        <span className="ml-auto text-muted-foreground">Vietnam time · 05:00 to 05:00</span>
      </div>
      <div
        className="max-h-[55vh] overflow-auto border-y border-border"
        role="region"
        aria-label="Screenings by room"
        tabIndex={0}
      >
        <div style={{ width: `${zoom * 100}%`, minWidth: zoom === 1 ? '100%' : `${zoom * 640}px` }}>
          <div className="sticky top-0 z-20 flex bg-panel text-center text-xs font-semibold">
            <span className="sticky left-0 z-10 w-20 shrink-0 bg-panel py-4 sm:w-32">Room</span>
            {days.map((date, i) => (
              <div key={date} className="min-w-0 flex-1 border-l border-border py-2">
                <span className="hidden sm:inline">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i]}{' '}
                </span>
                {date.slice(-2)}
                {zoom > 1 && (
                  <div className="mt-1 flex text-[10px] font-normal text-muted-foreground">
                    {Array.from({ length: ticks }, (_, j) => (
                      <span className="flex-1 text-left" key={j}>
                        {toVnTime(slot(date, j / ticks))}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          {rooms.map((room) => (
            <div key={room.id} className="flex min-h-16 border-t border-border">
              <div className="sticky left-0 z-10 flex w-20 shrink-0 flex-col justify-center break-words bg-panel px-2 text-xs font-semibold sm:w-32 sm:px-4">
                {room.name}
                <span className="text-[10px] font-normal text-muted-foreground">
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
                      backgroundImage: `linear-gradient(to right, rgb(128 128 128 / 15%) 1px, transparent 1px)`,
                      backgroundSize: `${100 / ticks}% 100%`,
                    }}
                    className="min-w-0 flex-1 border-l border-border odd:bg-white/[.025] enabled:cursor-crosshair enabled:hover:bg-sky-400/10 focus-visible:ring-2 focus-visible:ring-inset"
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
                        className={`absolute inset-y-3 min-w-px overflow-hidden rounded-sm text-left text-xs font-semibold ring-offset-1 ring-offset-black hover:z-[1] hover:ring-2 focus-visible:ring-2 ${colors[status(s)]} ${chosen ? 'ring-2 ring-white' : ''} ${filter && s.movieId !== filter ? 'opacity-30' : ''}`}
                      >
                        {width * zoom > 5 && (
                          <span className="block truncate px-1">
                            {toVnTime(s.startAt)}
                            <br />
                            {s.movie.title}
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
      <p className="min-h-12 p-3 text-xs leading-5 text-muted-foreground">
        {active
          ? describe(active)
          : add
            ? 'Click an open slot to add a screening. Use the exact time field for finer control.'
            : 'Focus or tap a screening to inspect it. Cleanup time is not drawn.'}
      </p>
    </div>
  );
}
