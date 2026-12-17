import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon, RotateCwIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import {
  getGetComboQueryKey,
  getListCombosQueryKey,
  useCreateCombo,
  useGetCombo,
  useUpdateCombo,
} from '@/api/generated/endpoints/combos/combos';
import { ComboStatus, ErrorCode, type Combo, type UpdateComboRequest } from '@/api/generated/model';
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
  comboFormSchema,
  comboToFormValues,
  diffComboUpdate,
  EMPTY_COMBO_FORM_VALUES,
  isPreviewableImageUrl,
  parseVndPrice,
  toCreateComboRequest,
  type ComboFormValues,
} from '@/features/combos/combo.schema';
import { ComboThumbnail } from '@/features/combos/combo-thumbnail';
import { formatCurrency } from '@/lib/format';

const TEXTAREA_CLASS =
  'flex min-h-20 w-full rounded-lg border border-input bg-surface-2 px-3.5 py-3 text-sm text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-error';

const FORM_FIELDS = ['code', 'name', 'description', 'imageUrl', 'price', 'status'] as const;

type ComboFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set to load a single combo via `useGetCombo`; omit to create. */
  comboId?: string;
  readOnly?: boolean;
};

export function ComboFormDialog({
  open,
  onOpenChange,
  comboId,
  readOnly = false,
}: ComboFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        comboId ? (
          <ComboDetailLoader comboId={comboId} readOnly={readOnly} onOpenChange={onOpenChange} />
        ) : (
          <ComboFormContent onOpenChange={onOpenChange} />
        )
      ) : null}
    </Dialog>
  );
}

function ComboDetailLoader({
  comboId,
  readOnly,
  onOpenChange,
}: {
  comboId: string;
  readOnly: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const detailQuery = useGetCombo(comboId);

  if (detailQuery.isPending) {
    return (
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{readOnly ? 'Combo details' : 'Edit combo'}</DialogTitle>
          <DialogDescription>Loading combo details…</DialogDescription>
        </DialogHeader>
        <div role="status" aria-busy="true" aria-label="Loading combo" className="space-y-3 py-2">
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
      (detailQuery.error.status === 404 || detailQuery.error.code === ErrorCode.COMBONOT_FOUND);
    return (
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{isNotFound ? 'Combo not found' : 'Could not load combo'}</DialogTitle>
          <DialogDescription>
            {isNotFound
              ? 'This combo no longer exists or may have been deleted.'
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
    <ComboFormContent
      key={`${detailQuery.data.data.id}:${detailQuery.data.data.updatedAt}`}
      combo={detailQuery.data.data}
      readOnly={readOnly}
      onOpenChange={onOpenChange}
    />
  );
}

function ComboFormContent({
  combo,
  readOnly = false,
  onOpenChange,
}: {
  combo?: Combo;
  readOnly?: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const isEdit = combo !== undefined;

  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeactivatePatch, setConfirmDeactivatePatch] = useState<UpdateComboRequest | null>(
    null,
  );

  const form = useForm<ComboFormValues>({
    resolver: zodResolver(comboFormSchema),
    defaultValues: isEdit ? comboToFormValues(combo) : EMPTY_COMBO_FORM_VALUES,
  });

  const invalidateList = () => queryClient.invalidateQueries({ queryKey: getListCombosQueryKey() });

  const createMutation = useCreateCombo({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetComboQueryKey(response.data.id), response);
        void invalidateList();
        toast.success(`Combo ${response.data.code} created`);
      },
    },
  });

  const updateMutation = useUpdateCombo({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetComboQueryKey(response.data.id), response);
        void invalidateList();
        toast.success(`Combo ${response.data.code} updated`);
      },
    },
  });

  const pending = createMutation.isPending || updateMutation.isPending;
  const disabled = readOnly || pending;

  const watched = useWatch({ control: form.control });
  const currentValues: ComboFormValues = {
    code: watched.code ?? '',
    name: watched.name ?? '',
    description: watched.description ?? '',
    imageUrl: watched.imageUrl ?? '',
    price: watched.price ?? '',
    status: (watched.status as ComboStatus | undefined) ?? ComboStatus.active,
  };

  const parsedPrice = parseVndPrice(currentValues.price);
  const noChanges = isEdit && Object.keys(diffComboUpdate(combo, currentValues)).length === 0;

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.COMBOCODE_TAKEN) {
        form.setError('code', { message: getErrorMessage(error) });
        return;
      }
      if (error.code === ErrorCode.COMBONOT_FOUND) {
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

  const submitPatch = (patch: UpdateComboRequest) => {
    if (!combo) return;
    updateMutation.mutate(
      { id: combo.id, data: patch },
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
      const body = diffComboUpdate(combo, values);
      if (Object.keys(body).length === 0) {
        onOpenChange(false);
        return;
      }
      // Require confirmation when switching an active combo to inactive (stop selling).
      if (combo.status === ComboStatus.active && body.status === ComboStatus.inactive) {
        setConfirmDeactivatePatch(body);
        return;
      }
      submitPatch(body);
      return;
    }

    createMutation.mutate(
      { data: toCreateComboRequest(values) },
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
              ? `Combo ${combo?.code ?? ''}`
              : isEdit
                ? `Edit combo ${combo.code}`
                : 'New combo'}
          </DialogTitle>
          <DialogDescription>
            {readOnly
              ? 'Read-only catalog item details. Only administrators can edit combos.'
              : isEdit
                ? 'Update default catalog details and price in VND. Per-cinema overrides are managed separately.'
                : 'Add a combo to the chain-wide catalog with a default price in VND.'}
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
                      Code <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder="COMBO_COUPLE"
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
                    <FormDescription>Stored in upper case.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Name <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Sweet Couple Combo"
                        disabled={disabled}
                        aria-required="true"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="price"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Default price (VND) <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        inputMode="numeric"
                        placeholder="95000"
                        disabled={disabled}
                        aria-required="true"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {parsedPrice !== null
                        ? `Preview: ${formatCurrency(parsedPrice)}`
                        : 'Non-negative whole number in VND.'}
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
                    <FormLabel>Status</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(v) => field.onChange(v as ComboStatus)}
                      disabled={disabled}
                    >
                      <FormControl>
                        <SelectTrigger aria-label="Status">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value={ComboStatus.active}>Active (selling)</SelectItem>
                        <SelectItem value={ComboStatus.inactive}>Inactive (stopped)</SelectItem>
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
                  <FormLabel>Description</FormLabel>
                  <FormControl>
                    <textarea
                      rows={3}
                      placeholder="1 large popcorn + 2 soft drinks (optional)"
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
                  <FormLabel>Image URL</FormLabel>
                  <FormControl>
                    <Input
                      type="url"
                      placeholder="https://… (optional)"
                      disabled={disabled}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {isPreviewableImageUrl(currentValues.imageUrl) ? (
              <ComboThumbnail
                src={currentValues.imageUrl}
                alt={currentValues.name || 'Combo preview'}
                size="preview"
              />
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
                      : 'Save changes'
                    : pending
                      ? 'Creating…'
                      : 'Create combo'}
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
        title={`Stop selling "${combo?.name ?? ''}"?`}
        description="Setting this combo to inactive stops new sales across cinemas without deleting existing cinema offerings."
        confirmLabel="Stop selling"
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
