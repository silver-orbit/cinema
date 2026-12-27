import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { getListCinemasQueryKey, useGetCinema } from '@/api/generated/endpoints/cinemas/cinemas';
import { useChangeUserCinema } from '@/api/generated/endpoints/users/users';
import { ErrorCode, type UserAdmin } from '@/api/generated/model';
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
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import {
  CinemaAssignmentPicker,
  type SelectedCinemaSummary,
} from '@/features/users/cinema-assignment-picker';
import {
  assignUserCinemaSchema,
  toChangeUserCinemaRequest,
  type AssignUserCinemaValues,
} from '@/features/users/user-actions.schema';
import { userQueryKeys } from '@/features/users/users.queries';

type AssignCinemaDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: UserAdmin;
};

export function AssignCinemaDialog({ open, onOpenChange, user }: AssignCinemaDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <AssignCinemaFormContent key={user.id} user={user} onOpenChange={onOpenChange} />
      ) : null}
    </Dialog>
  );
}

function AssignCinemaFormContent({
  user,
  onOpenChange,
}: {
  user: UserAdmin;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedCinema, setSelectedCinema] = useState<SelectedCinemaSummary | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const currentCinemaQuery = useGetCinema(user.cinemaId ?? '', {
    query: {
      enabled: Boolean(user.cinemaId),
      retry: false,
      staleTime: 5 * 60_000,
    },
  });

  const form = useForm<AssignUserCinemaValues>({
    resolver: zodResolver(assignUserCinemaSchema),
    defaultValues: { cinemaId: '' },
  });

  const watchedCinemaId = useWatch({ control: form.control, name: 'cinemaId' }) ?? '';

  const changeCinemaMutation = useChangeUserCinema({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(userQueryKeys.detail(response.data.id), response);
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        toast.success(
          t('Assigned cinema updated for {{fullName}}', { fullName: response.data.fullName }),
        );
      },
    },
  });

  const pending = changeCinemaMutation.isPending;
  const unchanged = Boolean(user.cinemaId && watchedCinemaId === user.cinemaId);

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.USERNOT_FOUND) {
        toast.error(getErrorMessage(error));
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        onOpenChange(false);
        return;
      }
      if (error.code === ErrorCode.USERCINEMA_NOT_FOUND) {
        void queryClient.invalidateQueries({ queryKey: getListCinemasQueryKey() });
        form.setError('cinemaId', { message: getErrorMessage(error) });
        return;
      }
      if (error.code === ErrorCode.USERINVALID_CINEMA) {
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        setFormError(getErrorMessage(error));
        return;
      }
    }

    const fieldErrors = toFieldErrors(error);
    if (fieldErrors.cinemaId) {
      form.setError('cinemaId', { message: fieldErrors.cinemaId });
      return;
    }
    setFormError(getErrorMessage(error));
  };

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    if (user.cinemaId && values.cinemaId === user.cinemaId) {
      return;
    }
    setConfirmOpen(true);
  });

  const handleConfirmReassign = () => {
    const cinemaId = form.getValues('cinemaId');
    setConfirmOpen(false);
    changeCinemaMutation.mutate(
      {
        id: user.id,
        data: toChangeUserCinemaRequest({ cinemaId }),
      },
      {
        onSuccess: () => onOpenChange(false),
        onError: handleError,
      },
    );
  };

  const currentCinema = currentCinemaQuery.data?.data;
  const targetLabel = selectedCinema
    ? `${selectedCinema.name} (${selectedCinema.province})`
    : t('the selected cinema');

  return (
    <>
      <DialogContent
        className="sm:max-w-xl"
        showCloseButton={!pending && !confirmOpen}
        onEscapeKeyDown={(e) => {
          if (pending || confirmOpen) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (pending || confirmOpen) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('Reassign cinema')}</DialogTitle>
          <DialogDescription>
            {t(
              'Move {{fullName}} ({{email}}) to another open cinema. Reassigning a cinema immediately signs out all of their active sessions.',
              { fullName: user.fullName, email: user.email },
            )}
          </DialogDescription>
        </DialogHeader>

        {user.cinemaId ? (
          <div className="rounded-lg border border-border bg-surface/60 px-3.5 py-2.5 text-xs">
            <span className="font-medium text-muted-foreground">{t('Current cinema:')} </span>
            {currentCinema ? (
              <span className="font-semibold text-foreground">
                {currentCinema.name} · {currentCinema.province}
              </span>
            ) : (
              <code className="font-mono text-soft-foreground">{user.cinemaId}</code>
            )}
          </div>
        ) : null}

        {formError ? (
          <Alert variant="error">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{formError}</AlertDescription>
          </Alert>
        ) : null}

        <Form {...form}>
          <form onSubmit={onSubmit} noValidate className="grid gap-4">
            <FormField
              control={form.control}
              name="cinemaId"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>
                    {t('New cinema')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <CinemaAssignmentPicker
                      value={field.value}
                      selectedCinema={selectedCinema}
                      currentCinemaId={user.cinemaId}
                      disabled={pending}
                      invalid={Boolean(fieldState.error)}
                      onSelect={(cinema) => {
                        field.onChange(cinema?.id ?? '');
                        setSelectedCinema(cinema);
                        setFormError(null);
                        if (cinema) form.clearErrors('cinemaId');
                      }}
                    />
                  </FormControl>
                  {unchanged ? (
                    <p className="text-xs text-muted-foreground">
                      {t(
                        'This employee is already assigned to that cinema. Pick a different cinema to reassign.',
                      )}
                    </p>
                  ) : null}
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
              <Button
                type="submit"
                disabled={pending || !watchedCinemaId || unchanged}
                aria-busy={pending || undefined}
              >
                {pending ? (
                  <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {pending ? t('Reassigning…') : t('Reassign cinema')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('Reassign cinema for {{fullName}}?', { fullName: user.fullName })}
        description={t(
          'Moving {{email}} to {{targetLabel}} will immediately sign out all of their active sessions.',
          { email: user.email, targetLabel },
        )}
        confirmLabel={t('Confirm reassignment')}
        variant="destructive"
        onConfirm={handleConfirmReassign}
      />
    </>
  );
}
