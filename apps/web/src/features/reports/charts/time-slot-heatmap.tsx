import { useTranslation } from 'react-i18next';
import { TimeSlotReportItemDtoSlot, type TimeSlotReportItemDto } from '@/api/generated/model';
import { Skeleton } from '@/components/ui/skeleton';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';

const TIME_SLOTS = [
  TimeSlotReportItemDtoSlot.morning,
  TimeSlotReportItemDtoSlot.afternoon,
  TimeSlotReportItemDtoSlot.evening,
  TimeSlotReportItemDtoSlot.night,
] as const;

const WEEKDAYS = [
  { day: 1, short: tKey('Mon', 'admin'), full: tKey('Monday', 'admin') },
  { day: 2, short: tKey('Tue', 'admin'), full: tKey('Tuesday', 'admin') },
  { day: 3, short: tKey('Wed', 'admin'), full: tKey('Wednesday', 'admin') },
  { day: 4, short: tKey('Thu', 'admin'), full: tKey('Thursday', 'admin') },
  { day: 5, short: tKey('Fri', 'admin'), full: tKey('Friday', 'admin') },
  { day: 6, short: tKey('Sat', 'admin'), full: tKey('Saturday', 'admin') },
  { day: 7, short: tKey('Sun', 'admin'), full: tKey('Sunday', 'admin') },
] as const;

const SLOT_META: Record<TimeSlotReportItemDtoSlot, { label: string; window: string }> = {
  morning: { label: tKey('Morning', 'admin'), window: '05:00–11:59' },
  afternoon: { label: tKey('Afternoon', 'admin'), window: '12:00–16:59' },
  evening: { label: tKey('Evening', 'admin'), window: '17:00–20:59' },
  night: { label: tKey('Night', 'admin'), window: '21:00–04:59' },
};

function cellTone(rate: number | null): string {
  if (rate === null) return 'bg-white/5 text-muted-foreground';
  if (rate === 0) return 'bg-white/10 text-muted-foreground';
  if (rate < 0.25) return 'bg-primary/15 text-foreground';
  if (rate < 0.5) return 'bg-primary/35 text-foreground';
  if (rate < 0.75) return 'bg-primary/60 text-primary-foreground';
  return 'bg-primary/85 text-primary-foreground';
}

type TimeSlotHeatmapProps = {
  items: TimeSlotReportItemDto[] | undefined;
  isLoading?: boolean;
};

/** Weekday x time-slot occupancy matrix; cells without screenings stay blank, never 0%. */
export function TimeSlotHeatmap({ items, isLoading = false }: TimeSlotHeatmapProps) {
  const { t } = useTranslation('admin');
  if (isLoading) {
    return (
      <div className="rounded-xl border border-white/10 bg-surface p-4" aria-busy="true">
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  const list = items ?? [];
  if (list.length === 0) {
    return (
      <div className="rounded-xl border border-white/10 bg-surface p-6 text-center text-sm text-muted-foreground">
        {t('No screenings in this period')}
      </div>
    );
  }

  const lookup = new Map<string, TimeSlotReportItemDto>();
  for (const item of list) {
    lookup.set(`${item.weekday}:${item.slot}`, item);
  }

  return (
    // `relative` keeps the absolutely positioned sr-only text inside this scroll container.
    <div
      role="region"
      aria-label={t('Occupancy table by weekday and time slot')}
      tabIndex={0}
      className="relative overflow-x-auto rounded-xl border border-white/10 bg-surface p-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <table
        className="w-full min-w-[540px] border-separate border-spacing-1.5 text-xs"
        aria-label={t('Occupancy by weekday and time slot')}
      >
        <thead>
          <tr>
            <th scope="col" className="px-2 py-1 text-left font-semibold text-muted-foreground">
              {t('Time slot')}
            </th>
            {WEEKDAYS.map((w) => (
              <th
                key={w.day}
                scope="col"
                aria-label={t(w.full)}
                className="px-2 py-1 text-center font-semibold text-muted-foreground"
              >
                {t(w.short)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {TIME_SLOTS.map((slot) => {
            const meta = SLOT_META[slot];
            return (
              <tr key={slot}>
                <th scope="row" className="px-2 py-2 text-left font-medium text-foreground">
                  <div>{t(meta.label)}</div>
                  <div className="text-[11px] font-normal text-muted-foreground">{meta.window}</div>
                </th>
                {WEEKDAYS.map((w) => {
                  const cell = lookup.get(`${w.day}:${slot}`);
                  if (!cell) {
                    return (
                      <td
                        key={w.day}
                        data-kind="empty"
                        className="rounded-md border border-dashed border-white/10 px-2 py-2 text-center text-muted-foreground"
                      >
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">{t('No screenings')}</span>
                      </td>
                    );
                  }
                  const pct =
                    cell.occupancyRate === null ? '—' : `${Math.round(cell.occupancyRate * 100)}%`;
                  return (
                    <td
                      key={w.day}
                      data-kind="screened"
                      className={cn(
                        'rounded-md px-2 py-2 text-center',
                        cellTone(cell.occupancyRate),
                      )}
                      title={t(
                        '{{weekday}} {{slot}}: {{rate}} occupancy ({{tickets}}, {{showtimes}})',
                        {
                          weekday: t(w.full),
                          slot: t(meta.label),
                          rate: pct,
                          tickets: t('{{count}} ticket', { count: cell.ticketsSold }),
                          showtimes: t('{{count}} showtime', { count: cell.showtimeCount }),
                        },
                      )}
                    >
                      <div className="font-semibold">{pct}</div>
                      <div className="text-[11px] opacity-80">
                        {t('{{count}} tix', { count: cell.ticketsSold })}
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted-foreground">
        {t('Dashed cells have no screenings in the selected period.')}
      </p>
    </div>
  );
}
