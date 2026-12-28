import { CONCESSION_TYPES, type ConcessionType } from '@repo/contracts';
import { keepPreviousData } from '@tanstack/react-query';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  OctagonXIcon,
  PencilIcon,
  RotateCwIcon,
  SearchIcon,
} from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/api/errors';
import { useListConcessions } from '@/api/generated/endpoints/concessions/concessions';
import { ConcessionStatus, type Concession, type ListConcessionsType } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { CONCESSION_TYPE_BADGE_STYLES } from '@/features/concessions/cinema-concession.schema';
import { ConcessionThumbnail } from '@/features/concessions/concession-thumbnail';
import { CONCESSION_TYPE_LABELS } from '@/features/concessions/concessions.search';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

const PICKER_PAGE_SIZE = 5;
const ALL_TYPES = '__all__';

export type SelectedCatalogItem = Pick<
  Concession,
  'id' | 'code' | 'name' | 'type' | 'price' | 'status' | 'imageUrl'
>;

type CatalogConcessionPickerProps = {
  value: string;
  configuredIds?: ReadonlySet<string>;
  disabled: boolean;
  invalid: boolean;
  onSelect: (item: SelectedCatalogItem) => void;
  onEditConfigured?: (concessionId: string) => void;
};

export function CatalogConcessionPicker({
  value,
  configuredIds,
  disabled,
  invalid,
  onSelect,
  onEditConfigured,
}: CatalogConcessionPickerProps) {
  const { t } = useTranslation('admin');
  const radioGroupName = useId();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<ListConcessionsType | undefined>(undefined);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim().slice(0, 100);
      setDebouncedQ((prev) => {
        if (prev !== next) setPage(1);
        return next;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const catalogQuery = useListConcessions(
    {
      page,
      limit: PICKER_PAGE_SIZE,
      ...(debouncedQ ? { q: debouncedQ } : {}),
      ...(typeFilter ? { type: typeFilter } : {}),
      sort: ['name:asc'],
    },
    { query: { placeholderData: keepPreviousData } },
  );

  const items = catalogQuery.data?.data ?? [];
  const meta = catalogQuery.data?.meta;
  const hasFilters = Boolean(debouncedQ || typeFilter);

  return (
    <div
      className={cn(
        'space-y-3 rounded-xl border bg-surface/60 p-3',
        invalid ? 'border-error' : 'border-border',
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label={t('Search catalog concessions')}
            placeholder={t('Search by code or name…')}
            value={searchInput}
            disabled={disabled}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault();
            }}
            className="h-10 pl-9"
          />
        </div>

        <Select
          value={typeFilter ?? ALL_TYPES}
          disabled={disabled}
          onValueChange={(next) => {
            setTypeFilter(next === ALL_TYPES ? undefined : (next as ListConcessionsType));
            setPage(1);
          }}
        >
          <SelectTrigger aria-label={t('Filter catalog type')} className="h-10 sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TYPES}>{t('All types')}</SelectItem>
            {CONCESSION_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {/* i18n-dynamic */ t(CONCESSION_TYPE_LABELS[type])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {catalogQuery.isLoading ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={t('Loading catalog concessions')}
          className="space-y-2 py-1"
        >
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
        </div>
      ) : catalogQuery.isError ? (
        <div className="space-y-2 py-1">
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">
              {getErrorMessage(catalogQuery.error)}
            </AlertDescription>
          </Alert>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={catalogQuery.isFetching}
            onClick={() => void catalogQuery.refetch()}
          >
            <RotateCwIcon className="size-4" aria-hidden="true" />
            {t('Try again')}
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="space-y-2 py-5 text-center">
          <p className="text-sm text-muted-foreground">
            {hasFilters
              ? t('No catalog concessions match your search.')
              : t('No catalog concessions yet.')}
          </p>
          {hasFilters ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchInput('');
                setDebouncedQ('');
                setTypeFilter(undefined);
                setPage(1);
              }}
            >
              {t('Clear search')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <fieldset className="grid gap-1.5 border-0 p-0">
            <legend className="sr-only">{t('Catalog concessions')}</legend>
            {items.map((item) => {
              const isSelected = value === item.id;
              const isKnownConfigured = configuredIds?.has(item.id) ?? false;
              const itemDisabled = disabled || isKnownConfigured;
              const type = item.type as ConcessionType;
              return (
                <div
                  key={item.id}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors',
                    isSelected
                      ? 'border-primary bg-primary/10'
                      : 'border-border bg-panel hover:border-primary/40 hover:bg-surface-2',
                    itemDisabled && 'opacity-70',
                    !itemDisabled &&
                      'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
                  )}
                >
                  <label
                    className={cn(
                      'flex min-w-0 flex-1 items-center gap-2.5 text-left',
                      itemDisabled ? 'cursor-not-allowed' : 'cursor-pointer',
                    )}
                  >
                    <input
                      type="radio"
                      name={radioGroupName}
                      value={item.id}
                      checked={isSelected}
                      disabled={itemDisabled}
                      onChange={() => onSelect(item)}
                      className="sr-only"
                    />
                    <ConcessionThumbnail src={item.imageUrl} alt={item.name} size="table" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold break-words text-foreground">
                          {item.name}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                            CONCESSION_TYPE_BADGE_STYLES[type],
                          )}
                        >
                          {/* i18n-dynamic */ t(CONCESSION_TYPE_LABELS[type])}
                        </span>
                        {isKnownConfigured ? (
                          <span className="inline-flex items-center rounded-sm bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-soft-foreground">
                            {t('Configured')}
                          </span>
                        ) : null}
                      </div>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="font-mono">{item.code}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {t('Default: {{price}}', { price: formatCurrency(item.price) })}
                        </span>
                        {item.status === ConcessionStatus.inactive ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-warning">{t('Catalog inactive')}</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                  </label>

                  {isKnownConfigured && onEditConfigured ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 shrink-0 px-2.5"
                      disabled={disabled}
                      aria-label={t('Edit existing {{name}}', { name: item.name })}
                      onClick={() => onEditConfigured(item.id)}
                    >
                      <PencilIcon className="size-3.5" aria-hidden="true" />
                      {t('Edit')}
                    </Button>
                  ) : (
                    <div
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-full border',
                        isSelected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-surface-2',
                      )}
                      aria-hidden="true"
                    >
                      {isSelected ? <CheckIcon className="size-3.5" /> : null}
                    </div>
                  )}
                </div>
              );
            })}
          </fieldset>

          {meta ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {t('Page {{page}} of {{totalPages}} ({{count}} item)', {
                  page: meta.page,
                  totalPages: Math.max(1, meta.totalPages),
                  count: meta.total,
                })}
              </span>
              {meta.totalPages > 1 ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5"
                    disabled={disabled || !meta.hasPreviousPage || catalogQuery.isFetching}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeftIcon className="size-3.5" aria-hidden="true" />
                    {t('Previous')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5"
                    disabled={disabled || !meta.hasNextPage || catalogQuery.isFetching}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    {t('Next')}
                    <ChevronRightIcon className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
