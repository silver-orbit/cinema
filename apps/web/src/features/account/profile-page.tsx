import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  Loader2Icon,
  OctagonXIcon,
  RotateCwIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { getGetMeQueryKey, useGetMe, useUpdateMe } from '@/api/generated/endpoints/me/me';
import type { Me } from '@/api/generated/model';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  createProfileSchema,
  diffProfileValues,
  hasProfileChanges,
  MIN_DATE_OF_BIRTH,
  todayInVietnam,
  toProfileFormValues,
  type ProfileFormValues,
} from '@/features/account/profile.schema';
import { updateSessionUser } from '@/features/auth/session';

function ProfileSkeleton() {
  const { t } = useTranslation('account');

  return (
    <section
      aria-label={t('Loading profile')}
      aria-busy="true"
      className="space-y-6 rounded-2xl border border-border bg-panel p-6 sm:p-8"
    >
      <div className="space-y-2">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-4 w-56" />
      </div>
      <div className="space-y-4 border-t border-border pt-6">
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-11 w-full rounded-lg" />
        <Skeleton className="h-11 w-full rounded-lg" />
        <Skeleton className="h-11 w-full rounded-lg" />
      </div>
      <div className="flex justify-end gap-3 pt-2">
        <Skeleton className="h-11 w-24 rounded-lg" />
        <Skeleton className="h-11 w-24 rounded-lg" />
      </div>
    </section>
  );
}

function ProfileForm({ me }: { me: Me }) {
  const { t } = useTranslation(['account', 'common']);
  const queryClient = useQueryClient();
  const updateMutation = useUpdateMe();
  const [baseline, setBaseline] = useState<ProfileFormValues>(() => toProfileFormValues(me));
  const [formError, setFormError] = useState<string | null>(null);

  const today = todayInVietnam();
  const schema = useMemo(() => createProfileSchema(today), [today]);

  const form = useForm<ProfileFormValues>({
    resolver: zodResolver(schema),
    defaultValues: baseline,
  });

  const watched = useWatch({ control: form.control });
  const currentValues: ProfileFormValues = {
    fullName: watched.fullName ?? baseline.fullName,
    phone: watched.phone ?? baseline.phone,
    dateOfBirth: watched.dateOfBirth ?? baseline.dateOfBirth,
  };
  const isChanged = hasProfileChanges(baseline, currentValues);

  const handleCancel = () => {
    setFormError(null);
    form.reset(baseline);
  };

  const onSubmit = async (values: ProfileFormValues) => {
    setFormError(null);
    const patch = diffProfileValues(baseline, values);
    if (Object.keys(patch).length === 0) return;

    try {
      const response = await updateMutation.mutateAsync({ data: patch });
      const nextBaseline = toProfileFormValues(response.data);
      queryClient.setQueryData(getGetMeQueryKey(), response);
      updateSessionUser(response.data);
      setBaseline(nextBaseline);
      form.reset(nextBaseline);
      toast.success(t('Profile updated'));
    } catch (error) {
      const fieldErrors = toFieldErrors(error);
      let applied = false;
      for (const field of ['fullName', 'phone', 'dateOfBirth'] as const) {
        if (fieldErrors[field]) {
          form.setError(field, { message: fieldErrors[field] });
          applied = true;
        }
      }
      if (!applied) {
        setFormError(getErrorMessage(error));
      }
    }
  };

  return (
    <section
      aria-labelledby="profile-heading"
      className="space-y-6 rounded-2xl border border-border bg-panel p-6 sm:p-8"
    >
      <div className="space-y-1">
        <h2 id="profile-heading" className="text-lg font-bold text-foreground">
          {t('Profile')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('Update your personal information.')}</p>
      </div>

      {/* Read-only email summary */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        <dl className="min-w-0 space-y-1.5">
          <dt className="text-xs font-semibold text-muted-foreground">Email</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 text-sm font-medium break-all text-foreground">
              {me.email}
            </span>
            {me.emailVerified ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-xs font-semibold text-success">
                <CheckCircle2Icon className="size-3" aria-hidden="true" />
                {t('Verified')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold text-warning">
                <AlertCircleIcon className="size-3" aria-hidden="true" />
                {t('Unverified')}
              </span>
            )}
          </dd>
        </dl>

        <Button
          asChild
          size="sm"
          variant="outline"
          className="h-8 shrink-0 self-start px-3 text-xs sm:self-center"
        >
          <Link to="/account/security">{t('Change')}</Link>
        </Button>
      </div>

      {formError && (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{formError}</AlertDescription>
        </Alert>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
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
                    autoComplete="name"
                    placeholder={t('Enter your full name')}
                    disabled={updateMutation.isPending}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Phone number')}</FormLabel>
                  <FormControl>
                    <Input
                      type="tel"
                      autoComplete="tel"
                      placeholder="0901234567"
                      disabled={updateMutation.isPending}
                      {...field}
                    />
                  </FormControl>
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
                      disabled={updateMutation.isPending}
                      className="scheme-dark"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-5">
            <Button
              type="button"
              variant="outline"
              disabled={!isChanged || updateMutation.isPending}
              onClick={handleCancel}
            >
              {t('Cancel')}
            </Button>
            <Button
              type="submit"
              disabled={!isChanged || updateMutation.isPending}
              aria-busy={updateMutation.isPending || undefined}
            >
              {updateMutation.isPending && (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              )}
              {updateMutation.isPending ? t('Saving...') : t('Save')}
            </Button>
          </div>
        </form>
      </Form>
    </section>
  );
}

export function AccountProfilePage() {
  const { t } = useTranslation(['account', 'common']);
  const { data, isPending, isError, error, refetch } = useGetMe();

  if (isPending) {
    return <ProfileSkeleton />;
  }

  if (isError || !data?.data) {
    return (
      <section className="space-y-4 rounded-2xl border border-border bg-panel p-6 sm:p-8">
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{getErrorMessage(error)}</AlertDescription>
        </Alert>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>
          <RotateCwIcon className="size-4" aria-hidden="true" />
          {t('Try again')}
        </Button>
      </section>
    );
  }

  return <ProfileForm key={data.data.id} me={data.data} />;
}
