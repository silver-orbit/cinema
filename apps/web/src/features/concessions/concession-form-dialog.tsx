import { zodResolver } from '@hookform/resolvers/zod';
import { CONCESSION_TYPES, type ConcessionType } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon, RotateCwIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import {
  getGetConcessionQueryKey,
  getListConcessionsQueryKey,
  useCreateConcession,
  useGetConcession,
  useUpdateConcession,
} from '@/api/generated/endpoints/concessions/concessions';
import {
  ConcessionStatus,
  ErrorCode,
  type Concession,
  type UpdateConcessionRequest,
} from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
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
  concessionFormSchema,
  concessionToFormValues,
  diffConcessionUpdate,
  EMPTY_CONCESSION_FORM_VALUES,
  isPreviewableImageUrl,
  parseVndPrice,
  toCreateConcessionRequest,
  type ConcessionFormValues,
} from '@/features/concessions/concession.schema';
import { ConcessionThumbnail } from '@/features/concessions/concession-thumbnail';
import { CONCESSION_TYPE_LABELS } from '@/features/concessions/concessions.search';
import { formatCurrency } from '@/lib/format';

const TEXTAREA_CLASS =
  'flex min-h-20 w-full rounded-lg border border-input bg-surface-2 px-3.5 py-3 text-sm text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-error';

const FORM_FIELDS = ['code', 'type', 'name', 'description', 'imageUrl', 'price', 'status'] as const;

type ConcessionFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set to load a single concession via `useGetConcession`; omit to create. */
  concessionId?: string;
  readOnly?: boolean;
};

export function ConcessionFormDialog({
  open,
  onOpenChange,
  concessionId,
  readOnly = false,
}: ConcessionFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        concessionId ? (
          <ConcessionDetailLoader
            concessionId={concessionId}
            readOnly={readOnly}
            onOpenChange={onOpenChange}
          />
        ) : (
          <ConcessionFormContent onOpenChange={onOpenChange} />
        )
      ) : null}
    </Dialog>
  );
}

function ConcessionDetailLoader({
  concessionId,
  readOnly,
  onOpenChange,
}: {
  concessionId: string;
  readOnly: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const detailQuery = useGetConcession(concessionId);

  if (detailQuery.isPending) {
    return (
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{readOnly ? t('Concession details') : t('Edit concession')}</DialogTitle>
          <DialogDescription>{t('Loading concession details…')}</DialogDescription>
        </DialogHeader>
        <div
          role="status"
          aria-busy="true"
          aria-label={t('Loading concession')}
          className="space-y-3 py-2"
        >
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-24 w-full" />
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
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {isNotFound ? t('Concession not found') : t('Could not load concession')}
          </DialogTitle>
          <DialogDescription>
            {isNotFound
              ? t('This concession no longer exists or may have been deleted.')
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
    <ConcessionFormContent
      key={detailQuery.data.data.id}
      concession={detailQuery.data.data}
      readOnly={readOnly}
      onOpenChange={onOpenChange}
    />
  );
}

function ConcessionFormContent({
  concession,
  readOnly = false,
  onOpenChange,
}: {
  concession?: Concession;
  readOnly?: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const isEdit = concession !== undefined;

  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeactivatePatch, setConfirmDeactivatePatch] =
    useState<UpdateConcessionRequest | null>(null);

  const form = useForm<ConcessionFormValues>({
    resolver: zodResolver(concessionFormSchema),
    defaultValues: isEdit ? concessionToFormValues(concession) : EMPTY_CONCESSION_FORM_VALUES,
  });

  const invalidateList = () =>
    queryClient.invalidateQueries({ queryKey: getListConcessionsQueryKey() });

  const createMutation = useCreateConcession({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetConcessionQueryKey(response.data.id), response);
        void invalidateList();
        toast.success(t('Concession {{code}} created', { code: response.data.code }));
      },
    },
  });

  const updateMutation = useUpdateConcession({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetConcessionQueryKey(response.data.id), response);
        void invalidateList();
        toast.success(t('Concession {{code}} updated', { code: response.data.code }));
      },
    },
  });

  const pending = createMutation.isPending || updateMutation.isPending;
  const disabled = readOnly || pending;

  const watched = useWatch({ control: form.control });
  const currentValues: ConcessionFormValues = {
    code: watched.code ?? '',
    type: (watched.type as ConcessionType | undefined) ?? 'combo',
    name: watched.name ?? '',
    description: watched.description ?? '',
    imageUrl: watched.imageUrl ?? '',
    price: watched.price ?? '',
    status: (watched.status as ConcessionStatus | undefined) ?? ConcessionStatus.active,
  };

  const parsedPrice = parseVndPrice(currentValues.price);
  const noChanges =
    isEdit && Object.keys(diffConcessionUpdate(concession, currentValues)).length === 0;

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.CONCESSIONCODE_TAKEN) {
        form.setError('code', { message: getErrorMessage(error) });
        return;
      }
      if (error.code === ErrorCode.CONCESSIONNOT_FOUND) {
        toast.error(getErrorMessage(error));
        void invalidateList();
        onOpenChange(false);
        return;
      }
    }
    const fieldErrors = toFieldErrors(error);
    let applied = false;
    for (const field of FORM_FIELDS) {
      if (fieldErrors[field]) {
        form.setError(field, { message: fieldErrors[field] });
        applied = true;
      }
    }
    if (!applied) setFormError(getErrorMessage(error));
  };

  const submitPatch = (patch: UpdateConcessionRequest) => {
    if (!concession) return;
    updateMutation.mutate(
      { id: concession.id, data: patch },
      {
        onSuccess: () => onOpenChange(false),
        onError: handleError,
      },
    );
  };

  const onSubmit = form.handleSubmit((values) => {
    if (readOnly) return;
    setFormError(null);

    if (isEdit) {
      const body = diffConcessionUpdate(concession, values);
      if (Object.keys(body).length === 0) {
        onOpenChange(false);
        return;
      }
      // Require confirmation when switching an active concession to inactive (stop selling).
      if (
        concession.status === ConcessionStatus.active &&
        body.status === ConcessionStatus.inactive
      ) {
        setConfirmDeactivatePatch(body);
        return;
      }
      submitPatch(body);
      return;
    }

    createMutation.mutate(
      { data: toCreateConcessionRequest(values) },
      {
        onSuccess: () => onOpenChange(false),
        onError: handleError,
      },
    );
  });

  return (
    <>
      <DialogContent
        className="max-w-xl"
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
              ? t('Concession {{code}}', { code: concession?.code ?? '' })
              : isEdit
                ? t('Edit concession {{code}}', { code: concession.code })
                : t('New concession')}
          </DialogTitle>
          <DialogDescription>
            {readOnly
              ? t('Read-only catalog item details. Only administrators can edit concessions.')
              : isEdit
                ? t(
                    'Update default catalog details, type and price in VND. Per-cinema overrides are managed separately.',
                  )
                : t(
                    'Add a food, drink or combo item to the chain-wide catalog with a default price in VND.',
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
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="code"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Code')} <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder="FD-POPCORN-L"
                        autoComplete="off"
                        disabled={disabled}
                        aria-required="true"
                        {...field}
                        onBlur={(e) => {
                          field.onBlur();
                          const normalized = e.target.value.trim().toUpperCase();
                          if (normalized !== field.value) {
                            form.setValue('code', normalized, { shouldDirty: true });
                          }
                        }}
                      />
                    </FormControl>
                    <FormDescription>{t('Stored in upper case.')}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="type"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Type')} <span className="text-required">*</span>
                    </FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(v) => field.onChange(v as ConcessionType)}
                      disabled={disabled}
                    >
                      <FormControl>
                        <SelectTrigger aria-label={t('Type')}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {CONCESSION_TYPES.map((type) => (
                          <SelectItem key={type} value={type}>
                            {/* i18n-dynamic */ t(CONCESSION_TYPE_LABELS[type])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormDescription>{t('Food, drink or combo.')}</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Name')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder={t('Caramel Popcorn (Large)')}
                      disabled={disabled}
                      aria-required="true"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="price"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Default price (VND)')} <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        inputMode="numeric"
                        placeholder="45000"
                        disabled={disabled}
                        aria-required="true"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {parsedPrice !== null
                        ? t('Preview: {{parsedPrice}}', {
                            parsedPrice: formatCurrency(parsedPrice),
                          })
                        : t('Non-negative whole number in VND.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Status')}</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(v) => field.onChange(v as ConcessionStatus)}
                      disabled={disabled}
                    >
                      <FormControl>
                        <SelectTrigger aria-label={t('Status')}>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={ConcessionStatus.active}>
                          {t('Active (selling)')}
                        </SelectItem>
                        <SelectItem value={ConcessionStatus.inactive}>
                          {t('Inactive (stopped)')}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Description')}</FormLabel>
                  <FormControl>
                    <textarea
                      rows={3}
                      placeholder={t('1 large popcorn + 2 soft drinks (optional)')}
                      disabled={disabled}
                      className={TEXTAREA_CLASS}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="imageUrl"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Image URL')}</FormLabel>
                  <FormControl>
                    <Input
                      type="url"
                      placeholder={t('https://… (optional)')}
                      disabled={disabled}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {isPreviewableImageUrl(currentValues.imageUrl) ? (
              <ConcessionThumbnail
                src={currentValues.imageUrl}
                alt={currentValues.name || t('Concession preview')}
                size="preview"
              />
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
                  disabled={pending || noChanges}
                  aria-busy={pending || undefined}
                >
                  {pending ? (
                    <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  {isEdit
                    ? pending
                      ? t('Saving…')
                      : t('Save changes')
                    : pending
                      ? t('Creating…')
                      : t('Create concession')}
                </Button>
              ) : null}
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>

      <ConfirmDialog
        open={confirmDeactivatePatch !== null}
        onOpenChange={(next) => {
          if (!next) setConfirmDeactivatePatch(null);
        }}
        title={t('Stop selling "{{name}}"?', { name: concession?.name ?? '' })}
        description={t(
          'Setting this concession to inactive stops new sales across cinemas without deleting existing cinema offerings.',
        )}
        confirmLabel={t('Stop selling')}
        onConfirm={() => {
          if (!confirmDeactivatePatch) return;
          const patch = confirmDeactivatePatch;
          setConfirmDeactivatePatch(null);
          submitPatch(patch);
        }}
      />
    </>
  );
}
