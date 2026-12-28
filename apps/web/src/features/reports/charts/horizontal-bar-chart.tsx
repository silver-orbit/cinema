import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/skeleton';

export type HorizontalBarItem = {
  id: string;
  label: string;
  value: number;
  meta?: string;
};

type HorizontalBarChartProps = {
  label: string;
  items: HorizontalBarItem[];
  formatValue: (value: number) => string;
  isLoading?: boolean;
  emptyMessage?: string;
};

/** Ranked horizontal bar visualization with a companion screen-reader data table. */
export function HorizontalBarChart({
  label,
  items,
  formatValue,
  isLoading = false,
  emptyMessage,
}: HorizontalBarChartProps) {
  const { t } = useTranslation('admin');
  if (isLoading) {
    return (
      <div className="space-y-3 rounded-xl border border-white/10 bg-surface p-4" aria-busy="true">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <Skeleton className="h-3.5 w-36" />
            <Skeleton className="h-3 w-full" />
          </div>
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-white/10 bg-surface p-6 text-center text-sm text-muted-foreground">
        {emptyMessage ?? t('No data in this period')}
      </div>
    );
  }

  const maxValue = Math.max(...items.map((item) => item.value), 0);

  return (
    <figure className="rounded-xl border border-white/10 bg-surface p-4">
      <div
        role="img"
        aria-label={t('{{label}} bar chart with {{count}} item', { label, count: items.length })}
        className="space-y-3"
      >
        {items.map((item) => {
          const widthPct =
            item.value > 0 ? Math.max(2, Math.round((item.value / maxValue) * 100)) : 0;
          return (
            <div key={item.id} className="space-y-1">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium text-foreground">{item.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  <span className="font-semibold text-foreground">{formatValue(item.value)}</span>
                  {item.meta ? ` · ${item.meta}` : null}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-primary transition-all"
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="sr-only">
        <table aria-label={t('{{label}} chart data', { label })}>
          <thead>
            <tr>
              <th scope="col">{t('Item')}</th>
              <th scope="col">{t('Value')}</th>
              <th scope="col">{t('Details')}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.label}</td>
                <td>{formatValue(item.value)}</td>
                <td>{item.meta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
