import type { TFunction } from 'i18next';
import { zodResolver } from '@hookform/resolvers/zod';
import { type ConcessionType } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangleIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  PencilIcon,
  RotateCwIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { getGetCinemaQueryKey } from '@/api/generated/endpoints/cinemas/cinemas';
import {
  getGetCinemaConcessionQueryKey,
  getListCatalogCinemaConcessionsQueryKey,
  getListCinemaConcessionsQueryKey,
  useGetCinemaConcession,
  useUpsertCinemaConcession,
} from '@/api/generated/endpoints/concessions/concessions';
import { ConcessionStatus, ErrorCode, type CinemaConcession } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { isUuid } from '@/features/cinemas/cinema.schema';
import {
  CatalogConcessionPicker,
  type SelectedCatalogItem,
} from '@/features/concessions/catalog-concession-picker';
import {
  cinemaConcessionFormSchema,
  CONCESSION_TYPE_BADGE_STYLES,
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

type CinemaConcessionFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cinemaId: string;
  cinemaName: string;
  /** Set to load an existing offering via `GET /admin/cinemas/:id/concessions/:concessionId`; omit to add. */
  concessionId?: string;
  configuredIds?: ReadonlySet<string>;
  readOnly?: boolean;
  /** Switches the dialog from Add mode into Edit mode for an already-configured concession. */
  onEditConcession?: (concessionId: string) => void;
};

function formatExistingPriceSummary(t: TFunction<'admin'>, offering: CinemaConcession): string {
  if (offering.priceOverride === null) {
    return t('Catalog default ({{price}})', { price: formatCurrency(offering.catalogPrice) });
  }
  if (offering.priceOverride === 0) {
    return t('{{price}} (Override · Free)', { price: formatCurrency(0) });
  }
  return t('{{price}} (Override)', { price: formatCurrency(offering.priceOverride) });
}

export function CinemaConcessionFormDialog({
  open,
  onOpenChange,
  cinemaId,
  cinemaName,
  concessionId,
  configuredIds,
  readOnly = false,
  onEditConcession,
}: CinemaConcessionFormDialogProps) {
  const [fallbackEditId, setFallbackEditId] = useState<string | undefined>(undefined);
  const activeConcessionId = concessionId ?? fallbackEditId;

  const handleOpenChange = (next: boolean) => {
    if (!next) setFallbackEditId(undefined);
    onOpenChange(next);
  };

  const handleSwitchToEdit = (id: string) => {
    if (onEditConcession) {
      onEditConcession(id);
    } else {
      setFallbackEditId(id);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      {open ? (
        activeConcessionId ? (
          <CinemaConcessionDetailLoader
            key={`${cinemaId}:${activeConcessionId}`}
            cinemaId={cinemaId}
            cinemaName={cinemaName}
            concessionId={activeConcessionId}
            readOnly={readOnly}
            onOpenChange={handleOpenChange}
          />
        ) : (
          <CinemaConcessionFormContent
            key={`${cinemaId}:new`}
            cinemaId={cinemaId}
            cinemaName={cinemaName}
            configuredIds={configuredIds}
            readOnly={readOnly}
            onOpenChange={handleOpenChange}
            onSwitchToEdit={handleSwitchToEdit}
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
  const { t } = useTranslation('admin');
  const detailQuery = useGetCinemaConcession(cinemaId, concessionId);

  if (detailQuery.isPending) {
    return (
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {readOnly ? t('Cinema offering details') : t('Edit cinema offering')}
          </DialogTitle>
          <DialogDescription>
            {t('Loading concession configuration for {{cinemaName}}…', { cinemaName })}
          </DialogDescription>
        </DialogHeader>
        <div
          role="status"
          aria-busy="true"
          aria-label={t('Loading cinema offering')}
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
            {isNotFound ? t('Offering not found') : t('Could not load cinema offering')}
          </DialogTitle>
          <DialogDescription>
            {isNotFound
              ? t(
                  'This concession offering no longer exists at this cinema or is outside your scope.',
                )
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
              {t('Try again')}
            </Button>
          ) : null}
          <DialogClose asChild>
            <Button type="button">{t('Close')}</Button>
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

function CinemaConcessionFormContent({
  cinemaId,
  cinemaName,
  offering,
  configuredIds,
  readOnly = false,
  onOpenChange,
  onSwitchToEdit,
}: {
  cinemaId: string;
  cinemaName: string;
  offering?: CinemaConcession;
  configuredIds?: ReadonlySet<string>;
  readOnly?: boolean;
  onOpenChange: (open: boolean) => void;
  onSwitchToEdit?: (concessionId: string) => void;
}) {
  const { t } = useTranslation('admin');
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

  const watched = useWatch({ control: form.control });
  const selectedConcessionId = watched.concessionId ?? '';
  const priceMode: PriceMode = watched.priceMode ?? 'inherit';
  const priceOverrideRaw = watched.priceOverride ?? '';
  const activeValue = watched.active ?? true;

  // Verify with the server on selection in Add mode so off-page (>20 items) existing offerings
  // cannot be silently overwritten with default values. 200 = already configured; 404 = safe to add.
  const hasSelectedId = !isEdit && isUuid(selectedConcessionId);
  const existingCheckQuery = useGetCinemaConcession(cinemaId, selectedConcessionId, {
    query: {
      enabled: hasSelectedId,
      retry: false,
      staleTime: 0,
    },
  });

  const isCheckingExisting = hasSelectedId && existingCheckQuery.isPending;
  const existingOffering =
    hasSelectedId && existingCheckQuery.isSuccess ? existingCheckQuery.data.data : undefined;
  const isConfirmedNew =
    hasSelectedId &&
    existingCheckQuery.isError &&
    existingCheckQuery.error instanceof ApiError &&
    (existingCheckQuery.error.status === 404 ||
      existingCheckQuery.error.code === ErrorCode.CONCESSIONNOT_FOUND);
  const existingCheckError =
    hasSelectedId && existingCheckQuery.isError && !isConfirmedNew
      ? existingCheckQuery.error
      : null;
  const addBlockedByCheck = hasSelectedId && !isConfirmedNew;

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
            ? t('Updated "{{name}}" for {{cinemaName}}', { name: response.data.name, cinemaName })
            : t('Configured "{{name}}" for {{cinemaName}}', {
                name: response.data.name,
                cinemaName,
              }),
        );
      },
    },
  });

  const pending = upsertMutation.isPending;
  const pickerDisabled = readOnly || pending;
  const fieldsDisabled =
    readOnly ||
    pending ||
    isCheckingExisting ||
    Boolean(existingOffering) ||
    Boolean(existingCheckError);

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
          t('This cinema or concession no longer exists, or is outside your assigned scope.'),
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
    if (readOnly || addBlockedByCheck) return;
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
            ? t('Offering {{code}}', { code: offering?.code ?? '' })
            : isEdit
              ? t('Edit offering {{code}}', { code: offering.code })
              : t('Configure cinema offering')}
        </DialogTitle>
        <DialogDescription>
          {readOnly
            ? t('Read-only offering configuration for {{cinemaName}}.', { cinemaName })
            : isEdit
              ? t(
                  'Configure availability and optional cinema-specific VND pricing at {{cinemaName}}. Chain catalog prices are not edited here.',
                  { cinemaName },
                )
              : t(
                  'Link a catalog concession to {{cinemaName}} with either its default catalog price or a custom cinema price in VND.',
                  { cinemaName },
                )}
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
                      CONCESSION_TYPE_BADGE_STYLES[itemType],
                    )}
                  >
                    {/* i18n-dynamic */ t(CONCESSION_TYPE_LABELS[itemType])}
                  </span>
                </div>
                <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span className="font-mono">{selectedCatalogItem.code}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {t('Catalog default: {{price}}', {
                      price: formatCurrency(selectedCatalogItem.price),
                    })}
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
                    {t('Catalog concession')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <CatalogConcessionPicker
                      value={field.value}
                      configuredIds={configuredIds}
                      disabled={pickerDisabled}
                      invalid={Boolean(fieldState.error)}
                      onSelect={(item) => {
                        field.onChange(item.id);
                        setSelectedCatalogItem(item);
                        setFormError(null);
                        form.clearErrors('concessionId');
                      }}
                      onEditConfigured={onSwitchToEdit}
                    />
                  </FormControl>
                  <FormDescription>
                    {t(
                      'Select an unconfigured item from the chain catalog. Catalog prices are read-only here.',
                    )}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          )}

          {isCheckingExisting ? (
            <div
              role="status"
              aria-busy="true"
              className="flex items-center gap-2 rounded-lg border border-border bg-surface/60 px-3 py-2 text-xs text-muted-foreground"
            >
              <Loader2Icon className="size-3.5 animate-spin" aria-hidden="true" />
              {t('Checking whether this concession is already configured for {{cinemaName}}…', {
                cinemaName,
              })}
            </div>
          ) : null}

          {existingOffering ? (
            <Alert variant="warning">
              <AlertTriangleIcon aria-hidden="true" />
              <AlertTitle>{t('Already configured for {{cinemaName}}', { cinemaName })}</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {t(
                    '“{{name}}” is already configured at this cinema ({{price}} · {{status}}). Switch to edit mode to update it without overwriting its current settings.',
                    {
                      name: existingOffering.name,
                      price: formatExistingPriceSummary(t, existingOffering),
                      status: existingOffering.active ? t('Active') : t('Inactive'),
                    },
                  )}
                </p>
                {onSwitchToEdit ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onSwitchToEdit(existingOffering.concessionId)}
                  >
                    <PencilIcon className="size-3.5" aria-hidden="true" />
                    {t('Edit existing configuration')}
                  </Button>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          {existingCheckError ? (
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertDescription className="flex flex-wrap items-center gap-3 text-error">
                <span>{getErrorMessage(existingCheckError)}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={existingCheckQuery.isFetching}
                  onClick={() => void existingCheckQuery.refetch()}
                >
                  <RotateCwIcon className="size-3.5" aria-hidden="true" />
                  {t('Try again')}
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          {selectedCatalogItem?.status === ConcessionStatus.inactive ? (
            <Alert variant="info">
              <InfoIcon className="text-primary" aria-hidden="true" />
              <AlertDescription>
                {t(
                  'This concession is currently inactive in the chain catalog and will stay hidden from public menus until reactivated in Concessions.',
                )}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid items-start gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="priceMode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Pricing rule')}</FormLabel>
                  <Select
                    value={field.value}
                    disabled={fieldsDisabled}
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
                      <SelectTrigger aria-label={t('Pricing rule')}>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="inherit">{t('Use catalog default price')}</SelectItem>
                      <SelectItem value="override">{t('Custom cinema price (VND)')}</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    {t('Use the catalog default price or set a custom VND price.')}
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
                  <FormLabel>{t('Cinema availability')}</FormLabel>
                  <Select
                    value={field.value ? 'active' : 'inactive'}
                    disabled={fieldsDisabled}
                    onValueChange={(next) => field.onChange(next === 'active')}
                  >
                    <FormControl>
                      <SelectTrigger aria-label={t('Cinema availability')}>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="active">{t('Active (selling at this cinema)')}</SelectItem>
                      <SelectItem value="inactive">
                        {t('Inactive (paused at this cinema)')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    {t('Controls sales only at {{cinemaName}}.', { cinemaName })}
                  </FormDescription>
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
                    {t('Custom cinema price (VND)')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      placeholder={t('55000 (or 0 for free)')}
                      disabled={fieldsDisabled}
                      aria-required="true"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>
                    {parsedOverride !== null
                      ? parsedOverride === 0
                        ? t('Preview: {{price}} (Free item)', { price: formatCurrency(0) })
                        : t('Preview: {{parsedOverride}}', {
                            parsedOverride: formatCurrency(parsedOverride),
                          })
                      : t('Whole number in VND (>= 0). Enter 0 for a free promotional item.')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}

          {effectivePreview !== null && !existingOffering ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface/60 px-3.5 py-2.5 text-xs">
              <span className="font-medium text-muted-foreground">
                {t('Effective price at cinema')}
              </span>
              <span className="font-bold tabular-nums text-foreground">
                {formatCurrency(effectivePreview)}{' '}
                {priceMode === 'inherit'
                  ? t('(catalog default)')
                  : effectivePreview === 0
                    ? t('(custom · Free)')
                    : t('(custom override)')}
              </span>
            </div>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {readOnly ? t('Close') : t('Cancel')}
              </Button>
            </DialogClose>
            {!readOnly ? (
              <Button
                type="submit"
                disabled={pending || noChanges || addBlockedByCheck}
                aria-busy={pending || undefined}
              >
                {pending ? (
                  <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {isEdit
                  ? pending
                    ? t('Saving…')
                    : t('Save offering')
                  : pending
                    ? t('Saving…')
                    : t('Add offering')}
              </Button>
            ) : null}
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
