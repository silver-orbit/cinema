import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import {
  getListSeatTypesQueryKey,
  useCreateSeatType,
  useUpdateSeatType,
} from '@/api/generated/endpoints/seat-types/seat-types';
import { ErrorCode, type SeatType } from '@/api/generated/model';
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
import {
  diffSeatType,
  seatTypeFormSchema,
  type SeatTypeFormValues,
} from '@/features/seat-types/seat-type.schema';

const DIMENSION_OPTIONS = [1, 2, 3, 4];

type SeatTypeFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set for edit mode; omit to create. */
  seatType?: SeatType;
};

export function SeatTypeFormDialog({ open, onOpenChange, seatType }: SeatTypeFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Remounting on each open resets the form without an effect. */}
      {open ? <SeatTypeFormContent seatType={seatType} onOpenChange={onOpenChange} /> : null}
    </Dialog>
  );
}

function SeatTypeFormContent({
  seatType,
  onOpenChange,
}: {
  seatType?: SeatType;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const isEdit = seatType !== undefined;

  const form = useForm<SeatTypeFormValues>({
    resolver: zodResolver(seatTypeFormSchema),
    defaultValues: {
      code: seatType?.code ?? '',
      name: seatType?.name ?? '',
      width: seatType?.width ?? 1,
      maxOccupancy: seatType?.maxOccupancy ?? 1,
    },
  });

  const invalidate = () =>
    // getListSeatTypesQueryKey() with no params returns ['/admin/seat-types'], a prefix of every
    // parameterized list key, so one call clears all filtered/paged variants.
    queryClient.invalidateQueries({ queryKey: getListSeatTypesQueryKey() });

  // Hook-level onSuccess still runs after the form unmounts (mutate() callbacks are
  // dropped then), so invalidation + toast must live here, not in mutate().
  const savedToast = (message: string) => () => {
    toast.success(message);
    void invalidate();
  };
  const createMutation = useCreateSeatType({
    mutation: { onSuccess: savedToast(t('Seat type created')) },
  });
  const updateMutation = useUpdateSeatType({
    mutation: { onSuccess: savedToast(t('Seat type updated')) },
  });

  const pending = createMutation.isPending || updateMutation.isPending;

  const watched = useWatch({ control: form.control });
  const currentValues: SeatTypeFormValues = {
    code: watched.code ?? '',
    name: watched.name ?? '',
    width: watched.width ?? 1,
    maxOccupancy: watched.maxOccupancy ?? 1,
  };
  const noChanges = isEdit && Object.keys(diffSeatType(seatType, currentValues)).length === 0;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    const handleError = (error: unknown) => {
      if (error instanceof ApiError && error.code === ErrorCode.SEAT_TYPECODE_TAKEN) {
        form.setError('code', { message: getErrorMessage(error) });
        return;
      }
      if (error instanceof ApiError && error.code === ErrorCode.SEAT_TYPEIN_USE) {
        setFormError(
          t('This seat type is used by room layouts or price lists. You can only change its name.'),
        );
        return;
      }
      if (error instanceof ApiError && error.code === ErrorCode.SEAT_TYPENOT_FOUND) {
        toast.error(getErrorMessage(error));
        onOpenChange(false);
        void invalidate();
        return;
      }
      const fieldErrors = toFieldErrors(error);
      let applied = false;
      for (const field of ['code', 'name', 'width', 'maxOccupancy'] as const) {
        if (fieldErrors[field]) {
          form.setError(field, { message: fieldErrors[field] });
          applied = true;
        }
      }
      if (!applied) setFormError(getErrorMessage(error));
    };

    if (isEdit) {
      const body = diffSeatType(seatType, values);
      // Trailing-whitespace-only edits produce an empty diff to skip the PATCH.
      if (Object.keys(body).length === 0) {
        onOpenChange(false);
        return;
      }
      updateMutation.mutate(
        { code: seatType.code, data: body },
        {
          onSuccess: () => onOpenChange(false),
          onError: handleError,
        },
      );
    } else {
      createMutation.mutate(
        { data: values },
        {
          onSuccess: () => onOpenChange(false),
          onError: handleError,
        },
      );
    }
  });

  return (
    <DialogContent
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
          {isEdit ? t('Edit seat type {{code}}', { code: seatType.code }) : t('New seat type')}
        </DialogTitle>
        <DialogDescription>
          {isEdit
            ? t('Code is fixed once created. Width or occupancy can change only while unused.')
            : t('Define a sellable seat type used by room layouts.')}
        </DialogDescription>
      </DialogHeader>

      {formError && (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{formError}</AlertDescription>
        </Alert>
      )}

      <Form {...form}>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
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
                    placeholder="VIP"
                    autoComplete="off"
                    disabled={isEdit || pending}
                    aria-required="true"
                    {...field}
                  />
                </FormControl>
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
                  {t('Name')} <span className="text-required">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    placeholder={t('VIP seat')}
                    disabled={pending}
                    aria-required="true"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <div className="grid grid-cols-2 gap-4">
            {(
              [
                ['width', t('Width (cells)')],
                ['maxOccupancy', t('Max occupancy (guests)')],
              ] as const
            ).map(([name, label]) => (
              <FormField
                key={name}
                control={form.control}
                name={name}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {label} <span className="text-required">*</span>
                    </FormLabel>
                    <Select
                      value={String(field.value)}
                      onValueChange={(v) => field.onChange(Number(v))}
                      disabled={pending}
                    >
                      <FormControl>
                        <SelectTrigger aria-required="true">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {DIMENSION_OPTIONS.map((n) => (
                          <SelectItem key={n} value={String(n)}>
                            {n}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {t('Cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending || noChanges} aria-busy={pending || undefined}>
              {pending && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
              {isEdit
                ? pending
                  ? t('Saving…')
                  : t('Save changes')
                : pending
                  ? t('Creating…')
                  : t('Create seat type')}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
