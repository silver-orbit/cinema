import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  InfoIcon,
  Loader2Icon,
  LogOutIcon,
  MonitorSmartphoneIcon,
  OctagonXIcon,
  RotateCwIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import {
  getGetPasswordOptionsQueryKey,
  useChangePassword,
  useGetPasswordOptions,
} from '@/api/generated/endpoints/auth/auth';
import {
  getGetMeQueryKey,
  getListMySessionsQueryKey,
  useConfirmEmailChange,
  useGetMe,
  useListMySessions,
  useRequestEmailChange,
  useRevokeMySession,
} from '@/api/generated/endpoints/me/me';
import {
  ErrorCode,
  PasswordOptionsAction,
  type Me,
  type Session,
  type SessionsResponse,
} from '@/api/generated/model';
import { ConfirmDialog } from '@/components/confirm-dialog';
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
import { OtpInput } from '@/components/ui/otp-input';
import { PasswordInput } from '@/components/ui/password-input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  changeEmailSchema,
  changePasswordSchema,
  confirmEmailSchema,
  sortSessions,
  type ChangeEmailValues,
  type ChangePasswordValues,
  type ConfirmEmailValues,
} from '@/features/account/security.schema';
import { signOut, updateSessionUser } from '@/features/auth/session';
import { useCountdown } from '@/hooks/use-countdown';
import { formatDate, formatTime } from '@/lib/format';

const RESEND_COOLDOWN_SECONDS = 60;
const OTP_FIELD_ERROR_CODES = new Set<string>([
  ErrorCode.AUTHOTP_INVALID,
  ErrorCode.AUTHOTP_ATTEMPTS_EXCEEDED,
]);

function ErrorBanner({ message }: { message: string }) {
  return (
    <Alert variant="error">
      <OctagonXIcon aria-hidden="true" />
      <AlertDescription className="text-error">{message}</AlertDescription>
    </Alert>
  );
}

function AccountCardSkeleton({ label }: { label: string }) {
  return (
    <section
      aria-label={label}
      aria-busy="true"
      className="space-y-6 rounded-2xl border border-border bg-panel p-6 sm:p-8"
    >
      <div className="space-y-2">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <div className="space-y-4 border-t border-border pt-6">
        <Skeleton className="h-11 w-full rounded-lg" />
        <Skeleton className="h-11 w-full rounded-lg" />
      </div>
      <div className="flex justify-end">
        <Skeleton className="h-11 w-36 rounded-lg" />
      </div>
    </section>
  );
}

function ChangePasswordForm({ onCancel }: { onCancel: () => void }) {
  const { t } = useTranslation(['account', 'common']);
  const queryClient = useQueryClient();
  const changeMutation = useChangePassword();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  useEffect(() => {
    form.setFocus('currentPassword');
  }, [form]);

  const onSubmit = async (values: ChangePasswordValues) => {
    setFormError(null);
    try {
      await changeMutation.mutateAsync({
        data: {
          currentPassword: values.currentPassword,
          newPassword: values.newPassword,
        },
      });
      form.reset();
      queryClient.setQueryData<SessionsResponse>(getListMySessionsQueryKey(), (prev) =>
        prev ? { ...prev, data: prev.data.filter((session) => session.current) } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: getListMySessionsQueryKey() });
      toast.success(t('Password changed'));
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === ErrorCode.AUTHCURRENT_PASSWORD_INVALID) {
          form.setError('currentPassword', { message: getErrorMessage(error) });
          return;
        }
        if (error.code === ErrorCode.AUTHPASSWORD_UNCHANGED) {
          form.setError('newPassword', { message: getErrorMessage(error) });
          return;
        }
        if (error.code === ErrorCode.AUTHPASSWORD_NOT_SET) {
          setFormError(getErrorMessage(error));
          void queryClient.invalidateQueries({ queryKey: getGetPasswordOptionsQueryKey() });
          return;
        }
      }

      const fieldErrors = toFieldErrors(error);
      let applied = false;
      for (const field of ['currentPassword', 'newPassword'] as const) {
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
    <>
      {formError && <ErrorBanner message={formError} />}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
          <FormField
            control={form.control}
            name="currentPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Current password')} <span className="text-required">*</span>
                </FormLabel>
                <FormControl>
                  <PasswordInput
                    autoComplete="current-password"
                    placeholder={t('Enter your current password')}
                    disabled={changeMutation.isPending}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="grid gap-5 lg:grid-cols-2">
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
                      disabled={changeMutation.isPending}
                      {...field}
                    />
                  </FormControl>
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
                      placeholder={t('Re-enter your new password')}
                      disabled={changeMutation.isPending}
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
              disabled={changeMutation.isPending}
              onClick={onCancel}
            >
              {t('Cancel')}
            </Button>
            <Button
              type="submit"
              disabled={changeMutation.isPending}
              aria-busy={changeMutation.isPending || undefined}
            >
              {changeMutation.isPending && (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              )}
              {changeMutation.isPending ? t('Updating...') : t('Change password')}
            </Button>
          </div>
        </form>
      </Form>
    </>
  );
}

function SetPasswordViaEmailNotice() {
  const { t } = useTranslation(['account', 'common']);
  const noticeHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    noticeHeadingRef.current?.focus();
  }, []);

  return (
    <div className="space-y-4">
      <h3
        ref={noticeHeadingRef}
        tabIndex={-1}
        className="text-sm font-semibold text-foreground outline-none"
      >
        {t('Set a password via email')}
      </h3>
      <Alert variant="info">
        <InfoIcon className="text-primary" aria-hidden="true" />
        <AlertDescription>
          {t(
            'This account does not have a password yet. Go to Forgot password to request a verification code and set your password. No code will be sent until you confirm on that page.',
          )}
        </AlertDescription>
      </Alert>
      <div>
        <Button asChild variant="outline">
          <Link to="/forgot-password">{t('Forgot password')}</Link>
        </Button>
      </div>
    </div>
  );
}

function PasswordSection() {
  const { t } = useTranslation(['account', 'common']);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [requested, setRequested] = useState(false);
  const optionsQuery = useGetPasswordOptions({ query: { enabled: requested } });

  const action = requested ? optionsQuery.data?.data.action : undefined;
  const isChecking = requested && optionsQuery.isPending;

  const handleCloseForm = () => {
    setRequested(false);
    requestAnimationFrame(() => {
      headingRef.current?.focus();
    });
  };

  return (
    <section
      aria-labelledby="security-password-heading"
      className="space-y-6 rounded-2xl border border-border bg-panel p-6 sm:p-8"
    >
      <div className="space-y-1">
        <h2
          id="security-password-heading"
          ref={headingRef}
          tabIndex={-1}
          className="text-lg font-bold text-foreground outline-none"
        >
          {t('Password')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(
            'Update your password regularly. Changing your password signs out your other devices.',
          )}
        </p>
      </div>

      {action === PasswordOptionsAction.change ? (
        <ChangePasswordForm onCancel={handleCloseForm} />
      ) : action === PasswordOptionsAction.set_via_email ? (
        <SetPasswordViaEmailNotice />
      ) : requested && optionsQuery.isError ? (
        <div className="space-y-4">
          <ErrorBanner message={getErrorMessage(optionsQuery.error)} />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={optionsQuery.isFetching}
            aria-busy={optionsQuery.isFetching || undefined}
            onClick={() => void optionsQuery.refetch()}
          >
            {optionsQuery.isFetching ? (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCwIcon className="size-4" aria-hidden="true" />
            )}
            {t('Try again')}
          </Button>
        </div>
      ) : (
        <div className="flex justify-end border-t border-border pt-5">
          <Button
            type="button"
            disabled={isChecking}
            aria-busy={isChecking || undefined}
            onClick={() => setRequested(true)}
          >
            {isChecking && <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />}
            {isChecking ? t('Checking...') : t('Change password')}
          </Button>
        </div>
      )}
    </section>
  );
}

type ConfirmEmailStepProps = {
  pendingEmail: string;
  remaining: number;
  isRunning: boolean;
  onStartCountdown: (seconds: number) => void;
  onCancel: () => void;
  onConfirmed: () => void;
};

function ConfirmEmailStep({
  pendingEmail,
  remaining,
  isRunning,
  onStartCountdown,
  onCancel,
  onConfirmed,
}: ConfirmEmailStepProps) {
  const { t } = useTranslation(['account', 'common']);
  const queryClient = useQueryClient();
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const requestMutation = useRequestEmailChange();
  const confirmMutation = useConfirmEmailChange();
  const [formError, setFormError] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);

  useEffect(() => {
    stepHeadingRef.current?.focus();
  }, []);

  const form = useForm<ConfirmEmailValues>({
    resolver: zodResolver(confirmEmailSchema),
    defaultValues: { code: '' },
  });

  const handleResend = async () => {
    setFormError(null);
    setResendNotice(null);
    try {
      await requestMutation.mutateAsync({ data: { newEmail: pendingEmail } });
      form.resetField('code');
      setResendNotice(t('A new verification code has been sent.'));
      onStartCountdown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      if (error instanceof ApiError && error.retryAfterSeconds !== undefined) {
        onStartCountdown(error.retryAfterSeconds);
      }
      setFormError(getErrorMessage(error));
    }
  };

  const onSubmit = async (values: ConfirmEmailValues) => {
    setFormError(null);
    setResendNotice(null);
    try {
      const response = await confirmMutation.mutateAsync({ data: { code: values.code } });
      queryClient.setQueryData(getGetMeQueryKey(), response);
      updateSessionUser(response.data);
      toast.success(t('Email updated'));
      onConfirmed();
    } catch (error) {
      if (error instanceof ApiError && OTP_FIELD_ERROR_CODES.has(error.code)) {
        form.setError('code', { message: getErrorMessage(error) });
        return;
      }

      const fieldErrors = toFieldErrors(error);
      if (fieldErrors.code) {
        form.setError('code', { message: fieldErrors.code });
        return;
      }

      setFormError(getErrorMessage(error));
    }
  };

  const isBusy = confirmMutation.isPending || requestMutation.isPending;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <h3
          ref={stepHeadingRef}
          tabIndex={-1}
          className="text-sm font-semibold text-foreground outline-none"
        >
          {t('Verify your new email')}
        </h3>
        <Alert variant="info">
          <InfoIcon className="text-primary" aria-hidden="true" />
          <AlertDescription className="min-w-0 break-words">
            <span>
              <Trans
                ns="account"
                i18nKey="We sent a 6-digit verification code to <email>{{email}}</email>."
                values={{ email: pendingEmail }}
                components={{ email: <span className="font-semibold text-foreground" /> }}
              />
            </span>
          </AlertDescription>
        </Alert>
      </div>

      {formError && <ErrorBanner message={formError} />}
      {resendNotice && (
        <p role="status" className="text-xs text-muted-foreground">
          {resendNotice}
        </p>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
          <FormField
            control={form.control}
            name="code"
            render={({ field }) => (
              <FormItem>
                <div className="flex items-center justify-between gap-2">
                  <FormLabel>
                    {t('Verification code')} <span className="text-required">*</span>
                  </FormLabel>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    disabled={isRunning || isBusy}
                    onClick={handleResend}
                  >
                    {requestMutation.isPending
                      ? t('Sending...')
                      : isRunning
                        ? t('Resend code ({{seconds}}s)', { seconds: remaining })
                        : t('Resend code')}
                  </Button>
                </div>
                <FormControl>
                  <OtpInput
                    value={field.value}
                    onChange={field.onChange}
                    disabled={confirmMutation.isPending}
                    aria-label={t('Verification code')}
                    className="grid w-full grid-cols-6 gap-1.5 sm:flex sm:gap-2 [&>input]:h-11 [&>input]:w-full sm:[&>input]:size-12"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-5">
            <Button type="button" variant="outline" disabled={isBusy} onClick={onCancel}>
              {t('Cancel')}
            </Button>
            <Button
              type="submit"
              disabled={confirmMutation.isPending}
              aria-busy={confirmMutation.isPending || undefined}
            >
              {confirmMutation.isPending && (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              )}
              {confirmMutation.isPending ? t('Confirming...') : t('Confirm email')}
            </Button>
          </div>
        </form>
      </Form>
    </div>
  );
}

function EmailSection({ me }: { me: Me }) {
  const { t } = useTranslation(['account', 'common']);
  const sectionHeadingRef = useRef<HTMLHeadingElement>(null);
  const requestMutation = useRequestEmailChange();
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const { remaining, isRunning, start, reset } = useCountdown();

  const form = useForm<ChangeEmailValues>({
    resolver: zodResolver(changeEmailSchema),
    defaultValues: { newEmail: '' },
  });

  const onRequestSubmit = async (values: ChangeEmailValues) => {
    setFormError(null);
    try {
      await requestMutation.mutateAsync({ data: { newEmail: values.newEmail } });
      setPendingEmail(values.newEmail);
      start(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      if (error instanceof ApiError) {
        if (
          error.code === ErrorCode.USEREMAIL_UNCHANGED ||
          error.code === ErrorCode.USEREMAIL_TAKEN
        ) {
          form.setError('newEmail', { message: getErrorMessage(error) });
          return;
        }
        if (error.retryAfterSeconds !== undefined) {
          start(error.retryAfterSeconds);
        }
      }

      const fieldErrors = toFieldErrors(error);
      if (fieldErrors.newEmail) {
        form.setError('newEmail', { message: fieldErrors.newEmail });
        return;
      }

      setFormError(getErrorMessage(error));
    }
  };

  const handleCancelConfirm = () => {
    setPendingEmail(null);
    setFormError(null);
    requestAnimationFrame(() => {
      sectionHeadingRef.current?.focus();
    });
  };

  const handleEmailConfirmed = () => {
    setPendingEmail(null);
    setFormError(null);
    reset();
    form.reset({ newEmail: '' });
    requestAnimationFrame(() => {
      sectionHeadingRef.current?.focus();
    });
  };

  return (
    <section
      aria-labelledby="security-email-heading"
      className="space-y-6 rounded-2xl border border-border bg-panel p-6 sm:p-8"
    >
      <div className="space-y-1">
        <h2
          id="security-email-heading"
          ref={sectionHeadingRef}
          tabIndex={-1}
          className="text-lg font-bold text-foreground outline-none"
        >
          Email
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('Change the email address used to sign in and receive booking confirmations.')}
        </p>
      </div>

      <dl className="rounded-xl border border-border bg-surface/60 p-4">
        <dt className="text-xs font-semibold text-muted-foreground">{t('Current email')}</dt>
        <dd className="mt-1.5 flex flex-wrap items-center gap-2">
          <span className="min-w-0 text-sm font-medium break-all text-foreground">{me.email}</span>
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

      {pendingEmail ? (
        <ConfirmEmailStep
          pendingEmail={pendingEmail}
          remaining={remaining}
          isRunning={isRunning}
          onStartCountdown={start}
          onCancel={handleCancelConfirm}
          onConfirmed={handleEmailConfirmed}
        />
      ) : (
        <>
          {formError && <ErrorBanner message={formError} />}

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onRequestSubmit)} noValidate className="space-y-5">
              <FormField
                control={form.control}
                name="newEmail"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      {t('New email')} <span className="text-required">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        autoComplete="email"
                        placeholder="new-email@example.com"
                        disabled={requestMutation.isPending}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex justify-end border-t border-border pt-5">
                <Button
                  type="submit"
                  disabled={requestMutation.isPending}
                  aria-busy={requestMutation.isPending || undefined}
                >
                  {requestMutation.isPending && (
                    <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
                  )}
                  {requestMutation.isPending ? t('Sending code...') : t('Send verification code')}
                </Button>
              </div>
            </form>
          </Form>
        </>
      )}
    </section>
  );
}

function DevicesSection() {
  const { t } = useTranslation(['account', 'common']);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const devicesHeadingRef = useRef<HTMLHeadingElement>(null);
  const sessionsQuery = useListMySessions();
  const revokeMutation = useRevokeMySession();
  const [sessionToRevoke, setSessionToRevoke] = useState<Session | null>(null);

  const sessions = useMemo(
    () => sortSessions(sessionsQuery.data?.data ?? []),
    [sessionsQuery.data?.data],
  );

  const handleConfirmRevoke = async () => {
    if (!sessionToRevoke) return;
    const targetId = sessionToRevoke.id;
    try {
      await revokeMutation.mutateAsync({ id: targetId });
      queryClient.setQueryData<SessionsResponse>(getListMySessionsQueryKey(), (prev) =>
        prev ? { ...prev, data: prev.data.filter((item) => item.id !== targetId) } : prev,
      );
      void queryClient.invalidateQueries({ queryKey: getListMySessionsQueryKey() });
      toast.success(t('Device signed out'));
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          devicesHeadingRef.current?.focus();
        }
      });
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.AUTHSESSION_NOT_FOUND) {
        void queryClient.invalidateQueries({ queryKey: getListMySessionsQueryKey() });
      }
      toast.error(getErrorMessage(error));
      throw error;
    }
  };

  const handleSignOutAll = async () => {
    try {
      await signOut({ all: true });
      toast.success(t('Signed out of all devices'));
      navigate('/login', { replace: true });
    } catch (error) {
      toast.error(getErrorMessage(error));
      throw error;
    }
  };

  return (
    <section
      aria-labelledby="security-devices-heading"
      className="space-y-6 rounded-2xl border border-border bg-panel p-6 sm:p-8"
    >
      <div className="space-y-1">
        <h2
          id="security-devices-heading"
          ref={devicesHeadingRef}
          tabIndex={-1}
          className="text-lg font-bold text-foreground outline-none"
        >
          {t('Devices')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t(
            'Review devices currently signed in to your account and sign out any you do not recognize.',
          )}
        </p>
      </div>

      {sessionsQuery.isPending ? (
        <div aria-label={t('Loading devices')} aria-busy="true" className="space-y-3">
          <Skeleton className="h-18 w-full rounded-xl" />
          <Skeleton className="h-18 w-full rounded-xl" />
        </div>
      ) : sessionsQuery.isError ? (
        <div className="space-y-4">
          <ErrorBanner message={getErrorMessage(sessionsQuery.error)} />
          <Button size="sm" variant="outline" onClick={() => void sessionsQuery.refetch()}>
            <RotateCwIcon className="size-4" aria-hidden="true" />
            {t('Try again')}
          </Button>
        </div>
      ) : sessions.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface/60 p-4 text-sm text-muted-foreground">
          {t('No active devices found.')}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-surface/60">
          {sessions.map((session) => {
            const deviceLabel = session.device || t('Unknown device');
            return (
              <li
                key={session.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-soft-foreground">
                    <MonitorSmartphoneIcon className="size-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold break-words text-foreground">
                        {deviceLabel}
                      </span>
                      {session.current && (
                        <span className="inline-flex items-center rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary">
                          {t('This device')}
                        </span>
                      )}
                    </div>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                      {session.ipAddress && (
                        <>
                          <span>{session.ipAddress}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>
                        {t('Last active {{date}} {{time}}', {
                          date: formatDate(session.lastUsedAt),
                          time: formatTime(session.lastUsedAt),
                        })}
                      </span>
                    </p>
                  </div>
                </div>

                {!session.current && (
                  <div className="shrink-0 self-start sm:self-center">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSessionToRevoke(session)}
                    >
                      {t('Sign out')}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={sessionToRevoke !== null}
        onOpenChange={(open) => {
          if (!open) setSessionToRevoke(null);
        }}
        title={t('Sign out of this device?')}
        description={
          sessionToRevoke
            ? sessionToRevoke.ipAddress
              ? t('Sign out "{{device}}" ({{ip}})? That device will need to sign in again.', {
                  device: sessionToRevoke.device || t('Unknown device'),
                  ip: sessionToRevoke.ipAddress,
                })
              : t('Sign out "{{device}}"? That device will need to sign in again.', {
                  device: sessionToRevoke.device || t('Unknown device'),
                })
            : undefined
        }
        confirmLabel={t('Sign out')}
        variant="destructive"
        onConfirm={handleConfirmRevoke}
      />

      <div className="flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          {t('Sign out of every active session, including this device.')}
        </p>
        <ConfirmDialog
          title={t('Sign out of all devices?')}
          description={t(
            'This will sign you out on all devices, including this one, and return you to the sign-in page.',
          )}
          confirmLabel={t('Sign out of all devices')}
          variant="destructive"
          onConfirm={handleSignOutAll}
          trigger={
            <Button type="button" variant="destructive" className="shrink-0">
              <LogOutIcon className="size-4" aria-hidden="true" />
              {t('Sign out of all devices')}
            </Button>
          }
        />
      </div>
    </section>
  );
}

export function AccountSecurityPage() {
  const { t } = useTranslation(['account', 'common']);
  const meQuery = useGetMe();

  return (
    <div className="space-y-6">
      <PasswordSection />

      {meQuery.isPending ? (
        <AccountCardSkeleton label={t('Loading email settings')} />
      ) : meQuery.isError || !meQuery.data?.data ? (
        <section className="space-y-4 rounded-2xl border border-border bg-panel p-6 sm:p-8">
          <ErrorBanner message={getErrorMessage(meQuery.error)} />
          <Button size="sm" variant="outline" onClick={() => void meQuery.refetch()}>
            <RotateCwIcon className="size-4" aria-hidden="true" />
            {t('Try again')}
          </Button>
        </section>
      ) : (
        <EmailSection me={meQuery.data.data} />
      )}

      <DevicesSection />
    </div>
  );
}
