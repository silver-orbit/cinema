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
  getGetCinemaQueryKey,
  getListCatalogCinemasQueryKey,
  getListCinemasQueryKey,
  useCreateCinema,
} from '@/api/generated/endpoints/cinemas/cinemas';
import { ErrorCode, type CinemaAdmin } from '@/api/generated/model';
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
  cinemaFormSchema,
  EMPTY_CINEMA_FORM_VALUES,
  slugifyCinemaName,
  toCreateCinemaRequest,
  type CinemaFormValues,
} from '@/features/cinemas/cinema.schema';

const FORM_FIELDS = ['name', 'slug', 'streetAddress', 'ward', 'province', 'phone'] as const;

type CinemaFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (cinema: CinemaAdmin) => void;
};

export function CinemaFormDialog({ open, onOpenChange, onCreated }: CinemaFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <CinemaFormDialogContent onOpenChange={onOpenChange} onCreated={onCreated} /> : null}
    </Dialog>
  );
}

function CinemaFormDialogContent({
  onOpenChange,
  onCreated,
}: {
  onOpenChange: (open: boolean) => void;
  onCreated?: (cinema: CinemaAdmin) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [slugTouched, setSlugTouched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<CinemaFormValues>({
    resolver: zodResolver(cinemaFormSchema),
    defaultValues: EMPTY_CINEMA_FORM_VALUES,
  });

  const watchedName = useWatch({ control: form.control, name: 'name' }) ?? '';

  const createMutation = useCreateCinema({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(getGetCinemaQueryKey(response.data.id), response);
        void queryClient.invalidateQueries({ queryKey: getListCinemasQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getListCatalogCinemasQueryKey() });
        toast.success(t('Cinema "{{name}}" created as draft', { name: response.data.name }));
        onCreated?.(response.data);
      },
    },
  });

  const pending = createMutation.isPending;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    createMutation.mutate(
      { data: toCreateCinemaRequest(values) },
      {
        onSuccess: () => onOpenChange(false),
        onError: (error) => {
          if (error instanceof ApiError && error.code === ErrorCode.CINEMASLUG_TAKEN) {
            form.setError('slug', { message: getErrorMessage(error) });
            return;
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
        },
      },
    );
  });

  return (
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
        <DialogTitle>{t('New cinema')}</DialogTitle>
        <DialogDescription>
          {t(
            'New cinemas start in draft status. Activate it from the list or detail page once ready.',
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
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Cinema name')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="CVA Landmark 81"
                      disabled={pending}
                      aria-required="true"
                      {...field}
                      onChange={(e) => {
                        field.onChange(e);
                        if (!slugTouched) {
                          form.setValue('slug', slugifyCinemaName(e.target.value), {
                            shouldValidate: false,
                          });
                        }
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="slug"
              render={({ field }) => (
                <FormItem>
                  <div className="flex items-center justify-between gap-2">
                    <FormLabel>
                      {t('Slug')} <span className="text-required">*</span>
                    </FormLabel>
                    <button
                      type="button"
                      disabled={pending || watchedName.trim().length === 0}
                      className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                      onClick={() => {
                        setSlugTouched(true);
                        form.setValue('slug', slugifyCinemaName(form.getValues('name')), {
                          shouldDirty: true,
                          shouldValidate: true,
                        });
                      }}
                    >
                      {t('From name')}
                    </button>
                  </div>
                  <FormControl>
                    <Input
                      placeholder="cts-landmark-81"
                      autoComplete="off"
                      disabled={pending}
                      aria-required="true"
                      {...field}
                      onChange={(e) => {
                        setSlugTouched(true);
                        field.onChange(e);
                      }}
                    />
                  </FormControl>
                  <FormDescription>{t('Lower-case letters, digits and hyphens.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="streetAddress"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Street address')} <span className="text-required">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    placeholder="720A Điện Biên Phủ"
                    disabled={pending}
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
              name="ward"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Ward / Commune')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Phường Thạnh Mỹ Tây"
                      disabled={pending}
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
              name="province"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Province / City')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="TP. Hồ Chí Minh"
                      disabled={pending}
                      aria-required="true"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <FormField
            control={form.control}
            name="phone"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Contact phone')}</FormLabel>
                <FormControl>
                  <Input
                    type="tel"
                    placeholder={t('1900 1234 (optional)')}
                    disabled={pending}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {t('Cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
              {pending ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : null}
              {pending ? t('Creating…') : t('Create draft cinema')}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
