import { zodResolver } from '@hookform/resolvers/zod';
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_BYTES } from '@repo/contracts';
import { ArrowLeftIcon, InfoIcon, Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { toast } from 'sonner';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { Container, headerOffset } from '@/components/layout/container';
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
import {
  forgotPasswordSchema,
  resetPasswordSchema,
  type ForgotPasswordValues,
  type ResetPasswordValues,
} from '@/features/auth/forgot-password.schema';
import { useForgotPassword, useResetPassword } from '@/features/auth/password-reset.api';
import { useCountdown } from '@/hooks/use-countdown';
import { cn } from '@/lib/cn';

const RESEND_COOLDOWN_SECONDS = 60;

const OTP_FIELD_ERROR_CODES = new Set(['AUTH.OTP_INVALID', 'AUTH.OTP_ATTEMPTS_EXCEEDED']);

type ErrorBannerProps = {
  message: string;
};

function ErrorBanner({ message }: ErrorBannerProps) {
  return (
    <Alert variant="error">
      <OctagonXIcon aria-hidden="true" />
      <AlertDescription className="text-error">{message}</AlertDescription>
    </Alert>
  );
}

type RequestStepProps = {
  onCodeSent: (email: string) => void;
};

function RequestCodeStep({ onCodeSent }: RequestStepProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const forgotMutation = useForgotPassword();

  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: ForgotPasswordValues) => {
    setFormError(null);
    try {
      await forgotMutation.mutateAsync({ email: values.email });
      onCodeSent(values.email);
    } catch (error) {
      const fieldErrors = toFieldErrors(error);
      if (fieldErrors.email) {
        form.setError('email', { message: fieldErrors.email });
        return;
      }
      setFormError(getErrorMessage(error));
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Forgot password</h1>
        <p className="text-sm text-muted-foreground">
          Enter your email address and we will send you a 6-digit verification code.
        </p>
      </div>

      {formError && <ErrorBanner message={formError} />}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-5">
          <FormField
            control={form.control}
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  Email <span className="text-required">*</span>
                </FormLabel>
                <FormControl>
                  <Input
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    disabled={forgotMutation.isPending}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            className="w-full uppercase tracking-[0.7px]"
            disabled={forgotMutation.isPending}
            aria-busy={forgotMutation.isPending || undefined}
          >
            {forgotMutation.isPending && (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            )}
            {forgotMutation.isPending ? 'Sending code...' : 'Send verification code'}
          </Button>
        </form>
      </Form>
    </div>
  );
}

type ResetStepProps = {
  email: string;
  remaining: number;
  isRunning: boolean;
  onStartCountdown: (seconds: number) => void;
};

function ResetPasswordStep({ email, remaining, isRunning, onStartCountdown }: ResetStepProps) {
  const navigate = useNavigate();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const forgotMutation = useForgotPassword();
  const resetMutation = useResetPassword();

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { code: '', newPassword: '', confirmPassword: '' },
  });

  const handleResend = async () => {
    setFormError(null);
    setResendNotice(null);
    try {
      await forgotMutation.mutateAsync({ email });
      form.resetField('code');
      setResendNotice('A new code has been requested.');
      onStartCountdown(RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      if (error instanceof ApiError && error.retryAfterSeconds !== undefined) {
        onStartCountdown(error.retryAfterSeconds);
      }
      setFormError(getErrorMessage(error));
    }
  };

  const onSubmit = async (values: ResetPasswordValues) => {
    setFormError(null);
    setResendNotice(null);
    try {
      await resetMutation.mutateAsync({
        email,
        code: values.code,
        newPassword: values.newPassword,
      });
      toast.success('Password reset. You can sign in now.');
      navigate('/login', { replace: true });
    } catch (error) {
      if (error instanceof ApiError && OTP_FIELD_ERROR_CODES.has(error.code)) {
        form.setError('code', { message: getErrorMessage(error) });
        return;
      }

      const fieldErrors = toFieldErrors(error);
      let appliedFieldError = false;
      for (const field of ['code', 'newPassword'] as const) {
        if (fieldErrors[field]) {
          form.setError(field, { message: fieldErrors[field] });
          appliedFieldError = true;
        }
      }
      if (!appliedFieldError) {
        setFormError(getErrorMessage(error));
      }
    }
  };

  const isBusy = resetMutation.isPending || forgotMutation.isPending;

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-extrabold tracking-tight text-foreground outline-none"
        >
          Reset password
        </h1>
        <Alert variant="info">
          <InfoIcon className="text-primary" aria-hidden="true" />
          <AlertDescription className="min-w-0 break-words">
            <span>
              If an account exists, we sent a code to{' '}
              <span className="font-semibold text-foreground">{email}</span>.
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
                    Verification code <span className="text-required">*</span>
                  </FormLabel>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    disabled={isRunning || isBusy}
                    onClick={handleResend}
                  >
                    {forgotMutation.isPending
                      ? 'Sending...'
                      : isRunning
                        ? `Resend code (${remaining}s)`
                        : 'Resend code'}
                  </Button>
                </div>
                <FormControl>
                  <OtpInput
                    value={field.value}
                    onChange={field.onChange}
                    disabled={resetMutation.isPending}
                    aria-label="Verification code"
                    className="grid w-full grid-cols-6 gap-1.5 sm:flex sm:gap-2 [&>input]:h-11 [&>input]:w-full sm:[&>input]:size-12"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="newPassword"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  New password <span className="text-required">*</span>
                </FormLabel>
                <FormControl>
                  <PasswordInput
                    autoComplete="new-password"
                    placeholder={`${PASSWORD_MIN_BYTES}–${PASSWORD_MAX_BYTES} UTF-8 bytes`}
                    disabled={resetMutation.isPending}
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
                  Confirm new password <span className="text-required">*</span>
                </FormLabel>
                <FormControl>
                  <PasswordInput
                    autoComplete="new-password"
                    placeholder="Re-enter your new password"
                    disabled={resetMutation.isPending}
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            className="w-full uppercase tracking-[0.7px]"
            disabled={resetMutation.isPending}
            aria-busy={resetMutation.isPending || undefined}
          >
            {resetMutation.isPending && (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            )}
            {resetMutation.isPending ? 'Resetting password...' : 'Reset password'}
          </Button>
        </form>
      </Form>
    </div>
  );
}

export function ForgotPassword() {
  // Kept only in React state (never localStorage), so refreshing returns to step 1.
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const { remaining, isRunning, start } = useCountdown();

  const handleCodeSent = (email: string) => {
    setSubmittedEmail(email);
    start(RESEND_COOLDOWN_SECONDS);
  };

  return (
    <Container
      className={cn(
        headerOffset,
        'flex min-h-[calc(100dvh-120px)] items-center justify-center pb-12',
      )}
    >
      <div className="w-full max-w-[490px] rounded-2xl border border-border bg-card p-6 shadow-2xl sm:p-8">
        {submittedEmail ? (
          <ResetPasswordStep
            email={submittedEmail}
            remaining={remaining}
            isRunning={isRunning}
            onStartCountdown={start}
          />
        ) : (
          <RequestCodeStep onCodeSent={handleCodeSent} />
        )}

        <div className="mt-6 border-t border-border pt-5 text-center">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Back to sign in
          </Link>
        </div>
      </div>
    </Container>
  );
}
