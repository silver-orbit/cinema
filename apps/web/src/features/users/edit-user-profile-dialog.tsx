import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { getGetMeQueryKey } from '@/api/generated/endpoints/me/me';
import { useUpdateUser } from '@/api/generated/endpoints/users/users';
import { ErrorCode, type UserAdmin } from '@/api/generated/model';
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
import { MIN_DATE_OF_BIRTH, todayInVietnam } from '@/features/account/profile.schema';
import { updateSessionUser, useSession } from '@/features/auth/session';
import {
  createAdminUserProfileSchema,
  diffAdminUserUpdate,
  userToProfileFormValues,
  type AdminUserProfileValues,
} from '@/features/users/user-actions.schema';
import { userQueryKeys } from '@/features/users/users.queries';

const PROFILE_FIELDS = ['fullName', 'email', 'phone', 'dateOfBirth'] as const;

type EditUserProfileDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: UserAdmin;
};

export function EditUserProfileDialog({ open, onOpenChange, user }: EditUserProfileDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <EditUserProfileFormContent key={user.id} user={user} onOpenChange={onOpenChange} />
      ) : null}
    </Dialog>
  );
}

function EditUserProfileFormContent({
  user,
  onOpenChange,
}: {
  user: UserAdmin;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const { user: currentUser } = useSession();
  const [formError, setFormError] = useState<string | null>(null);
  const today = useMemo(() => todayInVietnam(), []);
  const schema = useMemo(() => createAdminUserProfileSchema(today), [today]);

  const form = useForm<AdminUserProfileValues>({
    resolver: zodResolver(schema),
    defaultValues: userToProfileFormValues(user),
  });

  const updateMutation = useUpdateUser({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(userQueryKeys.detail(response.data.id), response);
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        if (currentUser?.id === response.data.id) {
          updateSessionUser({
            id: response.data.id,
            email: response.data.email,
            fullName: response.data.fullName,
            phone: response.data.phone,
            dateOfBirth: response.data.dateOfBirth,
            role: response.data.role,
            cinemaId: response.data.cinemaId,
            emailVerified: response.data.emailVerified,
            createdAt: response.data.createdAt,
          });
          void queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
        }
        toast.success(t('User profile updated'));
      },
    },
  });

  const pending = updateMutation.isPending;

  const watched = useWatch({ control: form.control });
  const currentValues: AdminUserProfileValues = {
    fullName: watched.fullName ?? '',
    email: watched.email ?? '',
    phone: watched.phone ?? '',
    dateOfBirth: watched.dateOfBirth ?? '',
  };
  const noChanges = Object.keys(diffAdminUserUpdate(user, currentValues)).length === 0;

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.USEREMAIL_TAKEN) {
        form.setError('email', {
          message: t('This email address is already in use by another account.'),
        });
        return;
      }
      if (error.code === ErrorCode.USERNOT_FOUND) {
        toast.error(getErrorMessage(error));
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.detail(user.id) });
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        onOpenChange(false);
        return;
      }
    }

    const fieldErrors = toFieldErrors(error);
    let applied = false;
    for (const field of PROFILE_FIELDS) {
      if (fieldErrors[field]) {
        form.setError(field, { message: fieldErrors[field] });
        applied = true;
      }
    }
    if (!applied) {
      setFormError(getErrorMessage(error));
    }
  };

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    const body = diffAdminUserUpdate(user, values);
    if (Object.keys(body).length === 0) {
      onOpenChange(false);
      return;
    }

    updateMutation.mutate(
      { id: user.id, data: body },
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
        <DialogTitle>{t('Edit user profile')}</DialogTitle>
        <DialogDescription>
          {t('Update profile details for {{fullName}}. Role changes are handled separately.', {
            fullName: user.fullName,
          })}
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
            name="fullName"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Full name')} <span className="text-required">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    placeholder="Linh Nguyen"
                    autoComplete="name"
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
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Email')} <span className="text-required">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    placeholder="user@cinema.local"
                    autoComplete="email"
                    disabled={pending}
                    aria-required="true"
                    {...field}
                  />
                </FormControl>
                <FormDescription>
                  {t('Changing the email marks the new address as verified immediately.')}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid items-start gap-4 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Phone')}</FormLabel>
                  <FormControl>
                    <Input
                      type="tel"
                      inputMode="tel"
                      placeholder="0901234567"
                      autoComplete="tel"
                      disabled={pending}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>{t('Leave blank to clear.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="dateOfBirth"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Date of birth')}</FormLabel>
                  <FormControl>
                    <Input
                      type="date"
                      min={MIN_DATE_OF_BIRTH}
                      max={today}
                      disabled={pending}
                      {...field}
                    />
                  </FormControl>
                  <FormDescription>{t('Leave blank to clear.')}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {t('Cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending || noChanges} aria-busy={pending || undefined}>
              {pending ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : null}
              {pending ? t('Saving…') : t('Save changes')}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
