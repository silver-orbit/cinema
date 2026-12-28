import { useState } from 'react';
import { MinusIcon, PlusIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PublicCinemaConcession } from '@/api/generated/model';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { tKey } from '@/i18n';
import { formatCurrency } from '@/lib/format';
import { cn } from '@/lib/cn';

const TYPE_LABELS = {
  food: tKey('Food', 'booking'),
  drink: tKey('Drink', 'booking'),
  combo: tKey('Combo', 'booking'),
} satisfies Record<PublicCinemaConcession['type'], string>;

const TYPE_TABS = [
  { value: 'all', label: tKey('All', 'booking') },
  { value: 'food', label: TYPE_LABELS.food },
  { value: 'drink', label: TYPE_LABELS.drink },
  { value: 'combo', label: TYPE_LABELS.combo },
] as const;

export function ConcessionPicker({
  items,
  unavailableIds,
  quantities,
  portionsUsed,
  maxPortions,
  readOnly,
  onChange,
}: {
  items: PublicCinemaConcession[];
  /** Concessions the server rejected. Shown as unavailable and not selectable. */
  unavailableIds: ReadonlySet<string>;
  quantities: ReadonlyMap<string, number>;
  portionsUsed: number;
  maxPortions: number;
  readOnly: boolean;
  onChange: (concessionId: string, quantity: number) => void;
}) {
  const { t } = useTranslation('booking');
  const [tab, setTab] = useState('all');
  const filtered = items.filter((item) => tab === 'all' || item.type === tab);
  const atCap = portionsUsed >= maxPortions;

  return (
    <div>
      <Tabs value={tab} onValueChange={setTab}>
        <div className="overflow-x-auto">
          <TabsList>
            {TYPE_TABS.map(({ value, label }) => (
              <TabsTrigger key={value} value={value} className="px-4 whitespace-nowrap sm:px-8">
                {t(label)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      </Tabs>
      {filtered.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {t('No concessions available for this cinema.')}
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {filtered.map((item) => {
            const qty = quantities.get(item.id) ?? 0;
            const unavailable = unavailableIds.has(item.id);
            const addDisabled = readOnly || unavailable || atCap;
            return (
              <li
                key={item.id}
                className={cn(
                  'flex gap-3 rounded-xl border border-border bg-panel p-3',
                  unavailable && 'opacity-50',
                )}
              >
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt=""
                    className="size-16 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <div
                    aria-hidden
                    className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-muted text-[10px] font-medium uppercase text-subtle-foreground"
                  >
                    {t(TYPE_LABELS[item.type])}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-sm font-medium">{item.name}</p>
                    <span className="shrink-0 text-sm">
                      {item.effectivePrice === 0 ? t('Free') : formatCurrency(item.effectivePrice)}
                    </span>
                  </div>
                  {item.description && (
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                      {item.description}
                    </p>
                  )}
                  {unavailable ? (
                    <p className="mt-1 text-xs text-destructive">{t('No longer available')}</p>
                  ) : (
                    <div className="mt-2 flex items-center gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-label={t('Remove one {{item}}', { item: item.name })}
                        disabled={readOnly || qty === 0}
                        onClick={() => onChange(item.id, qty - 1)}
                      >
                        <MinusIcon className="size-3.5" />
                      </Button>
                      <span
                        aria-label={t('{{item}} quantity', { item: item.name })}
                        className="w-6 text-center text-sm tabular-nums"
                      >
                        {qty}
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-label={t('Add one {{item}}', { item: item.name })}
                        disabled={addDisabled}
                        onClick={() => onChange(item.id, qty + 1)}
                      >
                        <PlusIcon className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
