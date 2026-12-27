import { keepPreviousData } from '@tanstack/react-query';
import {
  Building2Icon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  OctagonXIcon,
  RotateCwIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getErrorMessage } from '@/api/errors';
import { useListCinemas } from '@/api/generated/endpoints/cinemas/cinemas';
import {
  CinemaAdminStatus,
  ListCinemasStatus,
  type CinemaAdmin,
  type ListCinemasParams,
} from '@/api/generated/model';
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
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';

const PICKER_PAGE_SIZE = 6;
const ALL_STATUSES = '__all__';

const STATUS_LABELS: Record<CinemaAdminStatus, string> = {
  active: tKey('Active', 'admin'),
  draft: tKey('Draft', 'admin'),
  inactive: tKey('Inactive', 'admin'),
  closed: tKey('Closed', 'admin'),
};

const STATUS_BADGE_CLASSES: Record<CinemaAdminStatus, string> = {
  active: 'bg-success/15 text-success',
  draft: 'bg-surface-2 text-muted-foreground',
  inactive: 'bg-warning/15 text-warning',
  closed: 'bg-destructive/15 text-error',
};

export type SelectedCinemaSummary = Pick<
  CinemaAdmin,
  'id' | 'name' | 'province' | 'streetAddress' | 'ward' | 'status'
>;

type CinemaAssignmentPickerProps = {
  value: string;
  selectedCinema: SelectedCinemaSummary | null;
  onSelect: (cinema: CinemaAdmin | null) => void;
  /** Marks the user's currently assigned cinema in reassignment dialogs. */
  currentCinemaId?: string | null;
  disabled?: boolean;
  invalid?: boolean;
  id?: string;
};

function formatAddress(cinema: Pick<CinemaAdmin, 'streetAddress' | 'ward' | 'province'>): string {
  return [cinema.streetAddress, cinema.ward, cinema.province]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
}

export function CinemaAssignmentPicker({
  value,
  selectedCinema,
  onSelect,
  currentCinemaId,
  disabled = false,
  invalid = false,
  id,
}: CinemaAssignmentPickerProps) {
  const { t } = useTranslation('admin');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<ListCinemasStatus | undefined>(undefined);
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

  const params: ListCinemasParams = {
    page,
    limit: PICKER_PAGE_SIZE,
    ...(debouncedQ ? { q: debouncedQ } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    sort: ['name:asc'],
  };

  const cinemasQuery = useListCinemas(params, {
    query: {
      placeholderData: keepPreviousData,
    },
  });

  const cinemas = cinemasQuery.data?.data ?? [];
  const meta = cinemasQuery.data?.meta;
  const hasFilters = Boolean(debouncedQ || statusFilter);

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedQ('');
    setStatusFilter(undefined);
    setPage(1);
  };

  return (
    <div
      id={id}
      className={cn(
        'space-y-3 rounded-xl border bg-surface/60 p-3.5',
        invalid ? 'border-error' : 'border-border',
      )}
    >
      {selectedCinema && value === selectedCinema.id ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-primary">{t('Selected cinema')}</span>
              <span
                className={cn(
                  'inline-flex items-center rounded-sm px-1.5 py-0.5 text-[11px] font-semibold',
                  STATUS_BADGE_CLASSES[selectedCinema.status],
                )}
              >
                {t(STATUS_LABELS[selectedCinema.status])}
              </span>
            </div>
            <p className="mt-0.5 text-sm font-semibold break-words text-foreground">
              {selectedCinema.name}
              <span className="font-normal text-muted-foreground">
                {' '}
                · {selectedCinema.province}
              </span>
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => onSelect(null)}
            aria-label={t('Clear selected cinema')}
          >
            <XIcon className="size-4" aria-hidden="true" />
            {t('Clear')}
          </Button>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label={t('Search cinemas')}
            placeholder={t('Search by cinema name, slug, or address…')}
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
          value={statusFilter ?? ALL_STATUSES}
          disabled={disabled}
          onValueChange={(next) => {
            setStatusFilter(next === ALL_STATUSES ? undefined : (next as ListCinemasStatus));
            setPage(1);
          }}
        >
          <SelectTrigger aria-label={t('Filter cinema status')} className="h-10 sm:w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_STATUSES}>{t('All statuses')}</SelectItem>
            <SelectItem value={ListCinemasStatus.active}>{t('Active')}</SelectItem>
            <SelectItem value={ListCinemasStatus.draft}>{t('Draft')}</SelectItem>
            <SelectItem value={ListCinemasStatus.inactive}>{t('Inactive')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {cinemasQuery.isLoading ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={t('Loading cinemas')}
          className="space-y-2 py-1"
        >
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
        </div>
      ) : cinemasQuery.isError ? (
        <div className="space-y-2.5 py-1">
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">
              {getErrorMessage(cinemasQuery.error)}
            </AlertDescription>
          </Alert>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cinemasQuery.isFetching}
            onClick={() => void cinemasQuery.refetch()}
          >
            <RotateCwIcon className="size-4" aria-hidden="true" />
            {t('Try again')}
          </Button>
        </div>
      ) : cinemas.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <Building2Icon className="size-6 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground">
            {hasFilters ? t('No cinemas match your search.') : t('No cinemas available.')}
          </p>
          {hasFilters ? (
            <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
              {t('Clear search')}
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2.5">
          <div role="radiogroup" aria-label={t('Assignable cinemas')} className="grid gap-1.5">
            {cinemas.map((cinema) => {
              const isSelected = value === cinema.id;
              const isClosed = cinema.status === CinemaAdminStatus.closed;
              const isCurrent = Boolean(currentCinemaId && cinema.id === currentCinemaId);

              return (
                <button
                  key={cinema.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={disabled || isClosed}
                  onClick={() => onSelect(cinema)}
                  className={cn(
                    'flex w-full items-start justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
                    isSelected
                      ? 'border-primary bg-primary/10'
                      : 'border-border bg-panel hover:border-primary/40 hover:bg-surface-2',
                    (disabled || isClosed) &&
                      'cursor-not-allowed opacity-55 hover:border-border hover:bg-panel',
                  )}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold break-words text-foreground">
                        {cinema.name}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center rounded-sm px-1.5 py-0.5 text-[11px] font-semibold',
                          STATUS_BADGE_CLASSES[cinema.status],
                        )}
                      >
                        {t(STATUS_LABELS[cinema.status])}
                      </span>
                      {isCurrent ? (
                        <span className="inline-flex items-center rounded-sm bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-soft-foreground">
                          {t('Current')}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs break-words text-muted-foreground">
                      {formatAddress(cinema)}
                    </p>
                    {isClosed ? (
                      <p className="text-xs text-error">
                        {t('Closed cinemas cannot be assigned.')}
                      </p>
                    ) : null}
                  </div>
                  <div
                    className={cn(
                      'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
                      isSelected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-surface-2',
                    )}
                    aria-hidden="true"
                  >
                    {isSelected ? <CheckIcon className="size-3.5" /> : null}
                  </div>
                </button>
              );
            })}
          </div>

          {meta ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
              <span className="tabular-nums">
                {t('Page {{page}} of {{totalPages}} ({{count}} cinema)', {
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
                    disabled={disabled || !meta.hasPreviousPage || cinemasQuery.isFetching}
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
                    disabled={disabled || !meta.hasNextPage || cinemasQuery.isFetching}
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
