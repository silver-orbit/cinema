import { zodResolver } from '@hookform/resolvers/zod';
import { COMMON_ERROR_CODE } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { InfoIcon, Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { useResetUserPassword } from '@/api/generated/endpoints/users/users';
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
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { PasswordInput } from '@/components/ui/password-input';
import { useSession } from '@/features/auth/session';
import {
  resetUserPasswordSchema,
  type ResetUserPasswordValues,
} from '@/features/users/user-actions.schema';
import { userQueryKeys } from '@/features/users/users.queries';

const EMPTY_VALUES: ResetUserPasswordValues = {
  newPassword: '',
  confirmPassword: '',
};

type ResetUserPasswordDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: UserAdmin;
};

export function ResetUserPasswordDialog({
  open,
  onOpenChange,
  user,
}: ResetUserPasswordDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <ResetUserPasswordFormContent key={user.id} user={user} onOpenChange={onOpenChange} />
      ) : null}
    </Dialog>
  );
}

function ResetUserPasswordFormContent({
  user,
  onOpenChange,
}: {
  user: UserAdmin;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const { user: currentUser } = useSession();
  const isSelf = currentUser?.id === user.id;

  const [formError, setFormError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const form = useForm<ResetUserPasswordValues>({
    resolver: zodResolver(resetUserPasswordSchema),
    defaultValues: EMPTY_VALUES,
  });

  // Always clear password values from form state when closing/unmounting.
  useEffect(() => {
    return () => {
      form.reset(EMPTY_VALUES);
    };
  }, [form]);

  const closeAndClear = () => {
    setConfirmOpen(false);
    setFormError(null);
    form.reset(EMPTY_VALUES);
    onOpenChange(false);
  };

  const resetMutation = useResetUserPassword({
    mutation: {
      onSuccess: () => {
        toast.success(t('Password reset for {{fullName}}', { fullName: user.fullName }));
      },
    },
  });

  const pending = resetMutation.isPending;

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.USERNOT_FOUND) {
        toast.error(getErrorMessage(error));
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        closeAndClear();
        return;
      }
      if (error.code === COMMON_ERROR_CODE.FORBIDDEN || error.status === 403) {
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        setFormError(t('Only employee passwords can be reset by an admin.'));
        return;
      }
    }

    const fieldErrors = toFieldErrors(error);
    if (fieldErrors.newPassword) {
      form.setError('newPassword', { message: fieldErrors.newPassword });
      return;
    }
    setFormError(getErrorMessage(error));
  };

  const onSubmit = form.handleSubmit(() => {
    setFormError(null);
    setConfirmOpen(true);
  });

  const handleConfirmReset = () => {
    const newPassword = form.getValues('newPassword');
    setConfirmOpen(false);
    resetMutation.mutate(
      {
        id: user.id,
        data: { newPassword },
      },
      {
        onSuccess: () => {
          closeAndClear();
        },
        onError: handleError,
      },
    );
  };

  return (
    <>
      <DialogContent
        className="max-w-lg"
        showCloseButton={!pending && !confirmOpen}
        onEscapeKeyDown={(e) => {
          if (pending || confirmOpen) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (pending || confirmOpen) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('Reset employee password')}</DialogTitle>
          <DialogDescription>
            {t(
              'Set a new password for {{fullName}} ({{email}}). All active sessions for this user will be signed out immediately.',
              { fullName: user.fullName, email: user.email },
            )}
          </DialogDescription>
        </DialogHeader>

        {isSelf ? (
          <Alert variant="info">
            <InfoIcon className="text-primary" aria-hidden="true" />
            <AlertDescription>
              {t(
                'This is your own account. Resetting this password will sign you out on all devices.',
              )}
            </AlertDescription>
          </Alert>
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
              name="newPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('New password')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <PasswordInput
                      autoComplete="new-password"
                      placeholder={t('At least 8 characters')}
                      disabled={pending}
                      aria-required="true"
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>{t('Must be between 8 and 72 bytes.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="confirmPassword"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Confirm new password')} <span className="text-required">*</span>
                  </FormLabel>
                  <FormControl>
                    <PasswordInput
                      autoComplete="new-password"
                      placeholder={t('Re-enter the new password')}
                      disabled={pending}
                      aria-required="true"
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
                {pending ? (
                  <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {pending ? t('Resetting…') : t('Reset password')}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('Reset password for {{fullName}}?', { fullName: user.fullName })}
        description={
          isSelf
            ? t(
                'This replaces the password for {{email}} and immediately signs you out of all active sessions.',
                { email: user.email },
              )
            : t(
                'This replaces the password for {{email}} and immediately signs them out of all active sessions.',
                { email: user.email },
              )
        }
        confirmLabel={t('Confirm reset')}
        variant="destructive"
        onConfirm={handleConfirmReset}
      />
    </>
  );
}
