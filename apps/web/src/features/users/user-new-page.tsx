import { zodResolver } from '@hookform/resolvers/zod';
import { isCinemaRole } from '@repo/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon, InfoIcon, Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { getListCinemasQueryKey } from '@/api/generated/endpoints/cinemas/cinemas';
import { useCreateUser } from '@/api/generated/endpoints/users/users';
import { CreateUserRequestRole, ErrorCode } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { PasswordInput } from '@/components/ui/password-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CinemaAssignmentPicker,
  type SelectedCinemaSummary,
} from '@/features/users/cinema-assignment-picker';
import {
  buildCreateUserRequest,
  createEmployeeSchema,
  EMPLOYEE_ROLES,
  type CreateEmployeeValues,
  type EmployeeRole,
} from '@/features/users/user-actions.schema';
import { userQueryKeys } from '@/features/users/users.queries';
import { resolveUsersReturnTo } from '@/features/users/users.search';
import { getRoleLabel } from '@/layouts/role-label';

const EMPTY_FORM_VALUES: CreateEmployeeValues = {
  fullName: '',
  email: '',
  role: CreateUserRequestRole.staff,
  cinemaId: '',
  password: '',
  confirmPassword: '',
};

const CREATE_FIELDS = ['fullName', 'email', 'role', 'cinemaId', 'password'] as const;

export function UserNewPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const backTo = resolveUsersReturnTo(location.state);

  const [formError, setFormError] = useState<string | null>(null);
  const [selectedCinema, setSelectedCinema] = useState<SelectedCinemaSummary | null>(null);

  const form = useForm<CreateEmployeeValues>({
    resolver: zodResolver(createEmployeeSchema),
    defaultValues: EMPTY_FORM_VALUES,
  });

  // Always wipe password fields on unmount.
  useEffect(() => {
    return () => {
      form.reset(EMPTY_FORM_VALUES);
    };
  }, [form]);

  const role = useWatch({ control: form.control, name: 'role' }) ?? CreateUserRequestRole.staff;
  const requiresCinema = isCinemaRole(role);

  const createMutation = useCreateUser({
    mutation: {
      onSuccess: (response) => {
        queryClient.setQueryData(userQueryKeys.detail(response.data.id), response);
        void queryClient.invalidateQueries({ queryKey: userQueryKeys.lists() });
        toast.success(
          t('Employee account created for {{fullName}}', { fullName: response.data.fullName }),
        );
      },
    },
  });

  const pending = createMutation.isPending;

  const handleError = (error: unknown) => {
    if (error instanceof ApiError) {
      if (error.code === ErrorCode.USEREMAIL_TAKEN) {
        form.setError('email', {
          message: t('This email address is already in use by another account.'),
        });
        return;
      }
      if (error.code === ErrorCode.USERCINEMA_NOT_FOUND) {
        void queryClient.invalidateQueries({ queryKey: getListCinemasQueryKey() });
        form.setError('cinemaId', { message: getErrorMessage(error) });
        return;
      }
      if (error.code === ErrorCode.USERINVALID_CINEMA) {
        if (requiresCinema) {
          form.setError('cinemaId', { message: getErrorMessage(error) });
          return;
        }
        setFormError(getErrorMessage(error));
        return;
      }
    }

    const fieldErrors = toFieldErrors(error);
    let applied = false;
    for (const field of CREATE_FIELDS) {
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
    createMutation.mutate(
      { data: buildCreateUserRequest(values) },
      {
        onSuccess: (response) => {
          form.reset(EMPTY_FORM_VALUES);
          setSelectedCinema(null);
          void navigate(`/admin/users/${response.data.id}`, {
            replace: true,
            state: { returnTo: backTo },
          });
        },
        onError: handleError,
      },
    );
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2.5 h-8 text-muted-foreground">
          <Link to={backTo}>
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to users')}
          </Link>
        </Button>
        <h1 className="text-2xl font-extrabold tracking-tight">{t('New employee')}</h1>
        <p className="text-sm text-muted-foreground">
          {t(
            'Create an employee account for Staff, Manager, or Admin. Customers register themselves on the public site.',
          )}
        </p>
      </div>

      <section
        aria-label={t('Create employee form')}
        className="rounded-2xl border border-border bg-panel p-5 sm:p-6 lg:p-8"
      >
        {formError ? (
          <Alert variant="error" className="mb-5">
            <OctagonXIcon aria-hidden="true" />
            <AlertDescription className="text-error">{formError}</AlertDescription>
          </Alert>
        ) : null}

        <Form {...form}>
          <form onSubmit={onSubmit} noValidate className="space-y-5">
            <div className="grid items-start gap-5 sm:grid-cols-2">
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
                        placeholder="Minh Anh Nguyen"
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
                        placeholder="staff@cinema.local"
                        autoComplete="off"
                        disabled={pending}
                        aria-required="true"
                        {...field}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Counted as verified immediately; no verification email is sent.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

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
                    disabled={pending}
                    onValueChange={(value) => {
                      const nextRole = value as EmployeeRole;
                      field.onChange(nextRole);
                      setFormError(null);
                      if (!isCinemaRole(nextRole)) {
                        form.setValue('cinemaId', '', { shouldValidate: false });
                        form.clearErrors('cinemaId');
                        setSelectedCinema(null);
                      }
                    }}
                  >
                    <FormControl>
                      <SelectTrigger aria-label={t('Role')} className="sm:max-w-xs">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {EMPLOYEE_ROLES.map((employeeRole) => (
                        <SelectItem key={employeeRole} value={employeeRole}>
                          {getRoleLabel(employeeRole, t)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    {t(
                      'Staff and Manager require one assigned cinema. Admin has chain-wide access.',
                    )}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            {requiresCinema ? (
              <FormField
                control={form.control}
                name="cinemaId"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Assigned cinema')} <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <CinemaAssignmentPicker
                        value={field.value}
                        selectedCinema={selectedCinema}
                        disabled={pending}
                        invalid={Boolean(fieldState.error)}
                        onSelect={(cinema) => {
                          field.onChange(cinema?.id ?? '');
                          setSelectedCinema(cinema);
                          if (cinema) form.clearErrors('cinemaId');
                        }}
                      />
                    </FormControl>
                    <FormDescription>
                      {t('Search and pick one open cinema. Closed cinemas cannot be assigned.')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <Alert variant="info">
                <InfoIcon className="text-primary" aria-hidden="true" />
                <AlertDescription>
                  {t(
                    'Admin accounts operate chain-wide and are not assigned to a specific cinema.',
                  )}
                </AlertDescription>
              </Alert>
            )}

            <div className="grid items-start gap-5 border-t border-border pt-5 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('Password')} <span className="text-required">*</span>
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
                      {t('Confirm password')} <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <PasswordInput
                        autoComplete="new-password"
                        placeholder={t('Re-enter the password')}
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

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-5">
              {pending ? (
                <Button type="button" variant="outline" disabled>
                  {t('Cancel')}
                </Button>
              ) : (
                <Button variant="outline" asChild>
                  <Link to={backTo}>{t('Cancel')}</Link>
                </Button>
              )}
              <Button type="submit" disabled={pending} aria-busy={pending || undefined}>
                {pending ? (
                  <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                {pending ? t('Creating…') : t('Create employee')}
              </Button>
            </div>
          </form>
        </Form>
      </section>
    </div>
  );
}
