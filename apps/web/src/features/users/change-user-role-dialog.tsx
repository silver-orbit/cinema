import { zodResolver } from '@hookform/resolvers/zod';
import { isCinemaRole } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { InfoIcon, Loader2Icon, OctagonXIcon, RotateCwIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Trans, useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { getListCinemasQueryKey, useListCinemas } from '@/api/generated/endpoints/cinemas/cinemas';
import { useChangeUserRole } from '@/api/generated/endpoints/users/users';
import {
  CinemaAdminStatus,
  ErrorCode,
  type UserAdmin,
  type UserAdminRole,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  buildChangeUserRoleRequest,
  createChangeUserRoleSchema,
  type ChangeUserRoleValues,
} from '@/features/users/user-actions.schema';
import { userQueryKeys } from '@/features/users/users.queries';
import { USER_ROLES } from '@/features/users/users.search';
import { getRoleLabel } from '@/layouts/role-label';

const ASSIGNABLE_CINEMA_LIMIT = 100;

type ChangeUserRoleDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: UserAdmin;
};

export function ChangeUserRoleDialog({ open, onOpenChange, user }: ChangeUserRoleDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <ChangeUserRoleFormContent key={user.id} user={user} onOpenChange={onOpenChange} />
      ) : null}
    </Dialog>
  );
}

function ChangeUserRoleFormContent({
  user,
  onOpenChange,
}: {
  user: UserAdmin;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const hasExistingCinema = Boolean(user.cinemaId);
  const schema = useMemo(() => createChangeUserRoleSchema(hasExistingCinema), [hasExistingCinema]);

  const form = useForm<ChangeUserRoleValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      role: user.role,
      cinemaId: '',
    },
  });

  const selectedRole = useWatch({ control: form.control, name: 'role' }) ?? user.role;
  const needsCinemaSelection = isCinemaRole(selectedRole) && !hasExistingCinema;
  const keepsExistingCinema =
    selectedRole !== user.role && isCinemaRole(selectedRole) && hasExistingCinema;
  const clearsExistingCinema =
    selectedRole !== user.role && !isCinemaRole(selectedRole) && hasExistingCinema;

  const cinemasQuery = useListCinemas(
    { page: 1, limit: ASSIGNABLE_CINEMA_LIMIT },
    {
      query: {
        enabled: needsCinemaSelection,
        staleTime: 60_000,
      },
    },
  );

  const assignableCinemas = useMemo(
    () =>
      (cinemasQuery.data?.data ?? []).filter(
        (cinema) => cinema.status !== CinemaAdminStatus.closed,
      ),
    [cinemasQuery.data?.data],
  );

  const roleMutation = useChangeUserRole({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(userQueryKeys.detail(response.data.id), response);
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        toast.success(t('Role updated to {{role}}', { role: getRoleLabel(response.data.role, t) }));
      },
    },
  });

  const pending = roleMutation.isPending;
  const noChange = selectedRole === user.role;
  const cinemaUnavailable =
    needsCinemaSelection &&
    (cinemasQuery.isPending || cinemasQuery.isError || assignableCinemas.length === 0);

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
        if (needsCinemaSelection) {
          form.setError('cinemaId', { message: getErrorMessage(error) });
          return;
        }
        setFormError(getErrorMessage(error));
        return;
      }
      if (error.code === ErrorCode.USERINVALID_CINEMA) {
        if (needsCinemaSelection) {
          form.setError('cinemaId', { message: getErrorMessage(error) });
          return;
        }
        setFormError(getErrorMessage(error));
        return;
      }
      if (
        error.code === ErrorCode.USERCANNOT_CHANGE_OWN_ROLE ||
        error.code === ErrorCode.USERLAST_ADMIN
      ) {
        setFormError(getErrorMessage(error));
        return;
      }
    }

    const fieldErrors = toFieldErrors(error);
    let applied = false;
    for (const field of ['role', 'cinemaId'] as const) {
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
    if (values.role === user.role) {
      onOpenChange(false);
      return;
    }

    roleMutation.mutate(
      {
        id: user.id,
        data: buildChangeUserRoleRequest(user, values),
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
        <DialogTitle>{t('Change user role')}</DialogTitle>
        <DialogDescription>
          {t(
            "Change role for {{fullName}} ({{email}}). Changing a user's role immediately signs out all of their active sessions.",
            { fullName: user.fullName, email: user.email },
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
            name="role"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Role')} <span className="text-required">*</span>
                </FormLabel>
                <Select
                  value={field.value}
                  onValueChange={(value) => {
                    const nextRole = value as UserAdminRole;
                    field.onChange(nextRole);
                    setFormError(null);
                    if (!isCinemaRole(nextRole)) {
                      form.clearErrors('cinemaId');
                    }
                  }}
                  disabled={pending}
                >
                  <FormControl>
                    <SelectTrigger aria-label={t('Role')}>
                      <SelectValue />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {USER_ROLES.map((role) => (
                      <SelectItem key={role} value={role}>
                        {getRoleLabel(role, t)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormDescription>
                  <Trans
                    ns="admin"
                    i18nKey="Current role: <strong>{{role}}</strong>."
                    values={{ role: getRoleLabel(user.role, t) }}
                    components={{ strong: <span className="font-medium text-foreground" /> }}
                  />
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          {needsCinemaSelection ? (
            <FormField
              control={form.control}
              name="cinemaId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>
                    {t('Assigned cinema')} <span className="text-required">*</span>
                  </FormLabel>
                  {cinemasQuery.isPending ? (
                    <Skeleton
                      className="h-11 w-full rounded-lg"
                      role="status"
                      aria-busy="true"
                      aria-label={t('Loading cinemas')}
                    />
                  ) : cinemasQuery.isError ? (
                    <div className="space-y-2">
                      <Alert variant="error">
                        <OctagonXIcon aria-hidden="true" />
                        <AlertDescription className="text-error">
                          {getErrorMessage(cinemasQuery.error)}
                        </AlertDescription>
                      </Alert>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={cinemasQuery.isFetching}
                        onClick={() => void cinemasQuery.refetch()}
                      >
                        <RotateCwIcon className="size-4" aria-hidden="true" />
                        {t('Try again')}
                      </Button>
                    </div>
                  ) : assignableCinemas.length === 0 ? (
                    <Alert variant="info">
                      <InfoIcon className="text-primary" aria-hidden="true" />
                      <AlertDescription>
                        {t(
                          'No open cinemas are available for assignment. Closed cinemas cannot be assigned.',
                        )}
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Select
                      value={field.value}
                      onValueChange={(value) => {
                        field.onChange(value);
                        form.clearErrors('cinemaId');
                      }}
                      disabled={pending}
                    >
                      <FormControl>
                        <SelectTrigger aria-label={t('Assigned cinema')} aria-required="true">
                          <SelectValue placeholder={t('Select a cinema')} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {assignableCinemas.map((cinema) => (
                          <SelectItem key={cinema.id} value={cinema.id}>
                            {cinema.name} · {cinema.province}
                            {cinema.status !== CinemaAdminStatus.active
                              ? ` (${cinema.status === CinemaAdminStatus.draft ? t('draft') : t('inactive')})`
                              : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <FormDescription>
                    {t(
                      'Required when assigning Staff or Manager to a user without a cinema. Closed cinemas cannot be selected.',
                    )}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          ) : null}

          {keepsExistingCinema ? (
            <Alert variant="info">
              <InfoIcon className="text-primary" aria-hidden="true" />
              <AlertDescription>
                {t(
                  "This user's current cinema assignment will be kept when switching between Staff and Manager.",
                )}
              </AlertDescription>
            </Alert>
          ) : null}

          {clearsExistingCinema ? (
            <Alert variant="info">
              <InfoIcon className="text-primary" aria-hidden="true" />
              <AlertDescription>
                {t('Changing this user to {{role}} will clear their current cinema assignment.', {
                  role: getRoleLabel(selectedRole, t),
                })}
              </AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {t('Cancel')}
              </Button>
            </DialogClose>
            <Button
              type="submit"
              disabled={pending || noChange || cinemaUnavailable}
              aria-busy={pending || undefined}
            >
              {pending ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : null}
              {pending ? t('Updating…') : t('Change role')}
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogContent>
  );
}
