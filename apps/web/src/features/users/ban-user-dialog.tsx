import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { useBanUser, useUnbanUser } from '@/api/generated/endpoints/users/users';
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
import {
  BAN_REASON_MAX_LENGTH,
  banUserSchema,
  toBanUserRequest,
  type BanUserValues,
} from '@/features/users/user-actions.schema';
import { userQueryKeys } from '@/features/users/users.queries';

const TEXTAREA_CLASS =
  'flex min-h-24 w-full rounded-lg border border-input bg-surface-2 px-3.5 py-3 text-sm text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-error';

type UserStatusDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: UserAdmin;
};

export function BanUserDialog({ open, onOpenChange, user }: UserStatusDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <BanUserFormContent key={user.id} user={user} onOpenChange={onOpenChange} /> : null}
    </Dialog>
  );
}

function BanUserFormContent({
  user,
  onOpenChange,
}: {
  user: UserAdmin;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<BanUserValues>({
    resolver: zodResolver(banUserSchema),
    defaultValues: { reason: '' },
  });

  const reasonValue = useWatch({ control: form.control, name: 'reason' }) ?? '';

  const banMutation = useBanUser({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(userQueryKeys.detail(response.data.id), response);
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        toast.success(t('{{fullName}} has been banned', { fullName: response.data.fullName }));
      },
    },
  });

  const pending = banMutation.isPending;

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.USERNOT_FOUND) {
        toast.error(getErrorMessage(error));
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        onOpenChange(false);
        return;
      }
      if (error.code === ErrorCode.USERALREADY_BANNED) {
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        setFormError(getErrorMessage(error));
        return;
      }
      if (error.code === ErrorCode.USERCANNOT_BAN_SELF || error.code === ErrorCode.USERLAST_ADMIN) {
        setFormError(getErrorMessage(error));
        return;
      }
    }

    const fieldErrors = toFieldErrors(error);
    if (fieldErrors.reason) {
      form.setError('reason', { message: fieldErrors.reason });
      return;
    }
    setFormError(getErrorMessage(error));
  };

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    banMutation.mutate(
      {
        id: user.id,
        data: toBanUserRequest(values),
      },
      {
        onSuccess: () => onOpenChange(false),
        onError: handleError,
      },
    );
  });

  return (
    <DialogContent
      className="max-w-lg"
      showCloseButton={!pending}
      onEscapeKeyDown={(e) => {
        if (pending) e.preventDefault();
      }}
      onInteractOutside={(e) => {
        if (pending) e.preventDefault();
      }}
    >
      <DialogHeader>
        <DialogTitle>{t('Ban {{fullName}}?', { fullName: user.fullName })}</DialogTitle>
        <DialogDescription>
          {t(
            'Banning {{email}} immediately signs out all of their active sessions and blocks future sign-ins until an admin unbans the account.',
            { email: user.email },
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
          <FormField
            control={form.control}
            name="reason"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center justify-between gap-2">
                  <FormLabel>{t('Reason (optional)')}</FormLabel>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {reasonValue.trim().length}/{BAN_REASON_MAX_LENGTH}
                  </span>
                </div>
                <FormControl>
                  <textarea
                    rows={3}
                    placeholder={t('Record why this account is being banned (optional)')}
                    disabled={pending}
                    className={TEXTAREA_CLASS}
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t('Stored in the audit log only. The user does not see this reason.')}
                </FormDescription>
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
              variant="destructive"
              disabled={pending}
              aria-busy={pending || undefined}
            >
              {pending ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : null}
              {pending ? t('Banning…') : t('Confirm ban')}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}

export function UnbanUserDialog({ open, onOpenChange, user }: UserStatusDialogProps) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const unbanMutation = useUnbanUser({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(userQueryKeys.detail(response.data.id), response);
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        toast.success(t('{{fullName}} has been unbanned', { fullName: response.data.fullName }));
      },
    },
  });

  const handleOpenChange = (next: boolean) => {
    if (!next) setErrorMessage(null);
    onOpenChange(next);
  };

  const handleConfirm = async () => {
    setErrorMessage(null);
    try {
      await unbanMutation.mutateAsync({ id: user.id });
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === ErrorCode.USERNOT_FOUND) {
          toast.error(getErrorMessage(error));
          void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
          void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
          handleOpenChange(false);
          return;
        }
        if (error.code === ErrorCode.USERALREADY_ACTIVE) {
          void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
          void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        }
      }
      setErrorMessage(getErrorMessage(error));
      throw error;
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={handleOpenChange}
      title={t('Unban {{fullName}}?', { fullName: user.fullName })}
      description={t(
        'Unbanning {{email}} allows them to sign in again. Previously revoked sessions stay signed out.',
        { email: user.email },
      )}
      confirmLabel={t('Confirm unban')}
      onConfirm={handleConfirm}
    >
      {errorMessage ? (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{errorMessage}</AlertDescription>
        </Alert>
      ) : null}
    </ConfirmDialog>
  );
}
