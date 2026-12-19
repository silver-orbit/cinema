import { zodResolver } from '@hookform/resolvers/zod';
import { CONCESSION_TYPES, type ConcessionType } from '@repo/contracts';
import { keepPreviousData, useQueryClient } from '@tanstack/react-query';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  RotateCwIcon,
  SearchIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { getGetCinemaQueryKey } from '@/api/generated/endpoints/cinemas/cinemas';
import {
  getGetCinemaConcessionQueryKey,
  getListCatalogCinemaConcessionsQueryKey,
  getListCinemaConcessionsQueryKey,
  useGetCinemaConcession,
  useListConcessions,
  useUpsertCinemaConcession,
} from '@/api/generated/endpoints/concessions/concessions';
import {
  ConcessionStatus,
  ErrorCode,
  type CinemaConcession,
  type Concession,
  type ListConcessionsType,
} from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  cinemaConcessionFormSchema,
  EMPTY_CINEMA_CONCESSION_VALUES,
  hasCinemaConcessionChanges,
  offeringToFormValues,
  toUpsertCinemaConcessionRequest,
  type CinemaConcessionFormValues,
  type PriceMode,
} from '@/features/concessions/cinema-concession.schema';
import { parseVndPrice } from '@/features/concessions/concession.schema';
import { ConcessionThumbnail } from '@/features/concessions/concession-thumbnail';
import { CONCESSION_TYPE_LABELS } from '@/features/concessions/concessions.search';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

const PICKER_PAGE_SIZE = 5;
const ALL_TYPES = '__all__';

const TYPE_BADGE_STYLES: Record<ConcessionType, string> = {
  food: 'border-amber-500/30 bg-amber-500/15 text-amber-200',
  drink: 'border-sky-500/30 bg-sky-500/15 text-sky-200',
  combo: 'border-primary/30 bg-primary/15 text-primary',
};

type SelectedCatalogItem = Pick<
  Concession,
  'id' | 'code' | 'name' | 'type' | 'price' | 'status' | 'imageUrl'
>;

type CinemaConcessionFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cinemaId: string;
  cinemaName: string;
  /** Set to load an existing offering via `GET /cinemas/:id/concessions/:concessionId`; omit to add. */
  concessionId?: string;
  configuredIds?: ReadonlySet<string>;
  readOnly?: boolean;
};

export function CinemaConcessionFormDialog({
  open,
  onOpenChange,
  cinemaId,
  cinemaName,
  concessionId,
  configuredIds,
  readOnly = false,
}: CinemaConcessionFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        concessionId ? (
          <CinemaConcessionDetailLoader
            key={`${cinemaId}:${concessionId}`}
            cinemaId={cinemaId}
            cinemaName={cinemaName}
            concessionId={concessionId}
            readOnly={readOnly}
            onOpenChange={onOpenChange}
          />
        ) : (
          <CinemaConcessionFormContent
            key={`${cinemaId}:new`}
            cinemaId={cinemaId}
            cinemaName={cinemaName}
            configuredIds={configuredIds}
            readOnly={readOnly}
            onOpenChange={onOpenChange}
          />
        )
      ) : null}
    </Dialog>
  );
}

function CinemaConcessionDetailLoader({
  cinemaId,
  cinemaName,
  concessionId,
  readOnly,
  onOpenChange,
}: {
  cinemaId: string;
  cinemaName: string;
  concessionId: string;
  readOnly: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const detailQuery = useGetCinemaConcession(cinemaId, concessionId);

  if (detailQuery.isPending) {
    return (
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{readOnly ? 'Cinema offering details' : 'Edit cinema offering'}</DialogTitle>
          <DialogDescription>Loading concession configuration for {cinemaName}…</DialogDescription>
        </DialogHeader>
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading cinema offering"
          className="space-y-3 py-2"
        >
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
        </div>
      </DialogContent>
    );
  }

  if (detailQuery.isError || !detailQuery.data?.data) {
    const isNotFound =
      detailQuery.error instanceof ApiError &&
      (detailQuery.error.status === 404 ||
        detailQuery.error.code === ErrorCode.CONCESSIONNOT_FOUND);
    return (
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isNotFound ? 'Offering not found' : 'Could not load cinema offering'}
          </DialogTitle>
          <DialogDescription>
            {isNotFound
              ? 'This concession offering no longer exists at this cinema or is outside your scope.'
              : getErrorMessage(detailQuery.error)}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          {!isNotFound ? (
            <Button
              type="button"
              variant="outline"
              disabled={detailQuery.isFetching}
              onClick={() => void detailQuery.refetch()}
            >
              <RotateCwIcon className="size-4" aria-hidden="true" />
              Try again
            </Button>
          ) : null}
          <DialogClose asChild>
            <Button type="button">Close</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    );
  }

  return (
    <CinemaConcessionFormContent
      key={`${cinemaId}:${detailQuery.data.data.concessionId}`}
      cinemaId={cinemaId}
      cinemaName={cinemaName}
      offering={detailQuery.data.data}
      readOnly={readOnly}
      onOpenChange={onOpenChange}
    />
  );
}

function CatalogConcessionPicker({
  value,
  configuredIds,
  disabled,
  invalid,
  onSelect,
}: {
  value: string;
  configuredIds?: ReadonlySet<string>;
  disabled: boolean;
  invalid: boolean;
  onSelect: (item: SelectedCatalogItem) => void;
}) {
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
            aria-label="Search catalog concessions"
            placeholder="Search by code or name…"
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
          <SelectTrigger aria-label="Filter catalog type" className="h-10 sm:w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TYPES}>All types</SelectItem>
            {CONCESSION_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {CONCESSION_TYPE_LABELS[type]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {catalogQuery.isLoading ? (
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading catalog concessions"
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
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="space-y-2 py-5 text-center">
          <p className="text-sm text-muted-foreground">
            {hasFilters
              ? 'No catalog concessions match your search.'
              : 'No catalog concessions yet.'}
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
              Clear search
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <div role="radiogroup" aria-label="Catalog concessions" className="grid gap-1.5">
            {items.map((item) => {
              const isSelected = value === item.id;
              const isConfigured = configuredIds?.has(item.id) ?? false;
              const type = item.type as ConcessionType;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={disabled}
                  onClick={() => onSelect(item)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors',
                    isSelected
                      ? 'border-primary bg-primary/10'
                      : 'border-border bg-panel hover:border-primary/40 hover:bg-surface-2',
                    disabled && 'cursor-not-allowed opacity-55',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ConcessionThumbnail src={item.imageUrl} alt={item.name} size="table" />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold break-words text-foreground">
                          {item.name}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                            TYPE_BADGE_STYLES[type],
                          )}
                        >
                          {CONCESSION_TYPE_LABELS[type]}
                        </span>
                        {isConfigured ? (
                          <span className="inline-flex items-center rounded-sm bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-soft-foreground">
                            Configured
                          </span>
                        ) : null}
                      </div>
                      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                        <span className="font-mono">{item.code}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Default: {formatCurrency(item.price)}</span>
                        {item.status === ConcessionStatus.inactive ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-warning">Catalog inactive</span>
                          </>
                        ) : null}
                      </p>
                    </div>
                  </div>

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
                </button>
              );
            })}
          </div>

          {meta ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Page {meta.page} of {Math.max(1, meta.totalPages)} ({meta.total}{' '}
                {meta.total === 1 ? 'item' : 'items'})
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
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5"
                    disabled={disabled || !meta.hasNextPage || catalogQuery.isFetching}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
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

function CinemaConcessionFormContent({
  cinemaId,
  cinemaName,
  offering,
  configuredIds,
  readOnly = false,
  onOpenChange,
}: {
  cinemaId: string;
  cinemaName: string;
  offering?: CinemaConcession;
  configuredIds?: ReadonlySet<string>;
  readOnly?: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const isEdit = offering !== undefined;

  const [formError, setFormError] = useState<string | null>(null);
  const [selectedCatalogItem, setSelectedCatalogItem] = useState<SelectedCatalogItem | null>(
    offering
      ? {
          id: offering.concessionId,
          code: offering.code,
          name: offering.name,
          type: offering.type,
          price: offering.catalogPrice,
          status: offering.concessionStatus,
          imageUrl: offering.imageUrl,
        }
      : null,
  );

  const form = useForm<CinemaConcessionFormValues>({
    resolver: zodResolver(cinemaConcessionFormSchema),
    defaultValues: isEdit ? offeringToFormValues(offering) : EMPTY_CINEMA_CONCESSION_VALUES,
  });

  const upsertMutation = useUpsertCinemaConcession({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(
          getGetCinemaConcessionQueryKey(cinemaId, response.data.concessionId),
          response,
        );
        void queryClient.invalidateQueries({
          queryKey: getListCinemaConcessionsQueryKey(cinemaId),
        });
        void queryClient.invalidateQueries({
          queryKey: getListCatalogCinemaConcessionsQueryKey(cinemaId),
        });
        toast.success(
          isEdit
            ? `Updated "${response.data.name}" for ${cinemaName}`
            : `Configured "${response.data.name}" for ${cinemaName}`,
        );
      },
    },
  });

  const pending = upsertMutation.isPending;
  const disabled = readOnly || pending;

  const watched = useWatch({ control: form.control });
  const priceMode: PriceMode = watched.priceMode ?? 'inherit';
  const priceOverrideRaw = watched.priceOverride ?? '';
  const activeValue = watched.active ?? true;

  const parsedOverride = parseVndPrice(priceOverrideRaw);
  const noChanges =
    isEdit &&
    !hasCinemaConcessionChanges(offering, {
      priceMode,
      priceOverride: priceOverrideRaw,
      active: activeValue,
    });

  const catalogPrice = selectedCatalogItem?.price ?? null;
  const effectivePreview =
    priceMode === 'inherit' ? catalogPrice : parsedOverride !== null ? parsedOverride : null;

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.CONCESSIONCINEMA_CLOSED) {
        void queryClient.invalidateQueries({ queryKey: getGetCinemaQueryKey(cinemaId) });
        void queryClient.invalidateQueries({
          queryKey: getListCinemaConcessionsQueryKey(cinemaId),
        });
        setFormError(getErrorMessage(error));
        return;
      }
      if (error.code === ErrorCode.CONCESSIONNOT_FOUND) {
        void queryClient.invalidateQueries({
          queryKey: getListCinemaConcessionsQueryKey(cinemaId),
        });
        setFormError(
          'This cinema or concession no longer exists, or is outside your assigned scope.',
        );
        return;
      }
    }

    const fieldErrors = toFieldErrors(error);
    let applied = false;
    if (fieldErrors.priceOverride) {
      form.setError('priceOverride', { message: fieldErrors.priceOverride });
      applied = true;
    }
    if (fieldErrors.active) {
      form.setError('active', { message: fieldErrors.active });
      applied = true;
    }
    if (!applied) {
      setFormError(getErrorMessage(error));
    }
  };

  const onSubmit = form.handleSubmit((values) => {
    if (readOnly) return;
    setFormError(null);

    upsertMutation.mutate(
      {
        id: cinemaId,
        concessionId: values.concessionId,
        data: toUpsertCinemaConcessionRequest(values),
      },
      {
        onSuccess: () => onOpenChange(false),
        onError: handleError,
      },
    );
  });

  const itemType = selectedCatalogItem?.type as ConcessionType | undefined;

  return (
    <DialogContent
      className="sm:max-w-xl"
      showCloseButton={!pending}
      onEscapeKeyDown={(e) => {
        if (pending) e.preventDefault();
      }}
      onInteractOutside={(e) => {
        if (pending) e.preventDefault();
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {readOnly
            ? `Offering ${offering?.code ?? ''}`
            : isEdit
              ? `Edit offering ${offering.code}`
              : 'Configure cinema offering'}
        </DialogTitle>
        <DialogDescription>
          {readOnly
            ? `Read-only offering configuration for ${cinemaName}.`
            : isEdit
              ? `Configure availability and optional cinema-specific VND pricing at ${cinemaName}. Chain catalog prices are not edited here.`
              : `Link a catalog concession to ${cinemaName} with either its default catalog price or a custom cinema price in VND.`}
        </DialogDescription>
      </DialogHeader>

      {formError ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{formError}</AlertDescription>
        </Alert>
      ) : null}

      <Form {...form}>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          {isEdit && selectedCatalogItem && itemType ? (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-surface/60 p-3.5">
              <ConcessionThumbnail
                src={selectedCatalogItem.imageUrl}
                alt={selectedCatalogItem.name}
                size="table"
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold break-words text-foreground">
                    {selectedCatalogItem.name}
                  </p>
                  <span
                    className={cn(
                      'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                      TYPE_BADGE_STYLES[itemType],
                    )}
                  >
                    {CONCESSION_TYPE_LABELS[itemType]}
                  </span>
                </div>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span className="font-mono">{selectedCatalogItem.code}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Catalog default: {formatCurrency(selectedCatalogItem.price)}
                  </span>
                </p>
              </div>
            </div>
          ) : (
            <FormField
              control={form.control}
              name="concessionId"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>
                    Catalog concession <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <CatalogConcessionPicker
                      value={field.value}
                      configuredIds={configuredIds}
                      disabled={disabled}
                      invalid={Boolean(fieldState.error)}
                      onSelect={(item) => {
                        field.onChange(item.id);
                        setSelectedCatalogItem(item);
                        form.clearErrors('concessionId');
                      }}
                    />
                  </FormControl>
                  <FormDescription>
                    Select an existing item from the chain catalog. Catalog prices are read-only
                    here.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {selectedCatalogItem?.status === ConcessionStatus.inactive ? (
            <Alert variant="info">
              <InfoIcon className="text-primary" aria-hidden="true" />
              <AlertDescription>
                This concession is currently inactive in the chain catalog and will stay hidden from
                public menus until reactivated in Concessions.
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid items-start gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="priceMode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Pricing rule</FormLabel>
                  <Select
                    value={field.value}
                    disabled={disabled}
                    onValueChange={(next) => {
                      const mode = next as PriceMode;
                      field.onChange(mode);
                      if (mode === 'inherit') {
                        form.setValue('priceOverride', '', { shouldValidate: false });
                        form.clearErrors('priceOverride');
                      }
                    }}
                  >
                    <FormControl>
                      <SelectTrigger aria-label="Pricing rule">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="inherit">Use catalog default price</SelectItem>
                      <SelectItem value="override">Custom cinema price (VND)</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    Use the catalog default price or set a custom VND price.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="active"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Cinema availability</FormLabel>
                  <Select
                    value={field.value ? 'active' : 'inactive'}
                    disabled={disabled}
                    onValueChange={(next) => field.onChange(next === 'active')}
                  >
                    <FormControl>
                      <SelectTrigger aria-label="Cinema availability">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="active">Active (selling at this cinema)</SelectItem>
                      <SelectItem value="inactive">Inactive (paused at this cinema)</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>Controls sales only at {cinemaName}.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          {priceMode === 'override' ? (
            <FormField
              control={form.control}
              name="priceOverride"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    Custom cinema price (VND) <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      placeholder="55000 (or 0 for free)"
                      disabled={disabled}
                      aria-required="true"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    {parsedOverride !== null
                      ? parsedOverride === 0
                        ? `Preview: ${formatCurrency(0)} (Free item)`
                        : `Preview: ${formatCurrency(parsedOverride)}`
                      : 'Whole number in VND (>= 0). Enter 0 for a free promotional item.'}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}

          {effectivePreview !== null ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface/60 px-3.5 py-2.5 text-xs">
              <span className="font-medium text-muted-foreground">Effective price at cinema</span>
              <span className="font-bold tabular-nums text-foreground">
                {formatCurrency(effectivePreview)}
                {priceMode === 'inherit'
                  ? ' (catalog default)'
                  : effectivePreview === 0
                    ? ' (custom · Free)'
                    : ' (custom override)'}
              </span>
            </div>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {readOnly ? 'Close' : 'Cancel'}
              </Button>
            </DialogClose>
            {!readOnly ? (
              <Button
                type="submit"
                disabled={pending || noChanges}
                aria-busy={pending || undefined}
              >
                {pending ? (
                  <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {isEdit
                  ? pending
                    ? 'Saving…'
                    : 'Save offering'
                  : pending
                    ? 'Saving…'
                    : 'Add offering'}
              </Button>
            ) : null}
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
