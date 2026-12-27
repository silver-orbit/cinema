import { zodResolver } from '@hookform/resolvers/zod';
import type { BookingLookup } from '@repo/contracts';
import { ArrowLeftIcon, InfoIcon, Loader2Icon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Trans, useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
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
import { OtpInput } from '@/components/ui/otp-input';
import { resendCooldownSeconds } from '@/features/auth/verify-email';
import { useRequestGuestBookingLookup, useVerifyGuestBookingLookup } from './booking-lookup.api';
import {
  getLookupOtpErrorMessage,
  isLookupOtpFieldError,
  isRateLimitError,
  LOOKUP_MAX_OTP_ATTEMPTS,
  LOOKUP_OTP_COOLDOWN_SECONDS,
  LOOKUP_OTP_VALIDITY_MINUTES,
  lookupVerifyFormSchema,
  type LookupVerifyFormValues,
} from './booking-lookup.schema';

type BookingLookupVerifyStepProps = {
  lookupRequest: BookingLookup;
  lastSentAt: number | undefined;
  remaining: number;
  isRunning: boolean;
  onStartCountdown: (seconds: number) => void;
  onCodeResent: (sentAt: number) => void;
  onVerified: (result: { expiresAt: string | null }) => void;
  onStartOver: () => void;
};

export function BookingLookupVerifyStep({
  lookupRequest,
  lastSentAt,
  remaining,
  isRunning,
  onStartCountdown,
  onCodeResent,
  onVerified,
  onStartOver,
}: BookingLookupVerifyStepProps) {
  const { t } = useTranslation(['booking', 'common']);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const verifyMutation = useVerifyGuestBookingLookup();
  const resendMutation = useRequestGuestBookingLookup();

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const form = useForm<LookupVerifyFormValues>({
    resolver: zodResolver(lookupVerifyFormSchema),
    defaultValues: { code: '' },
  });

  const isBusy = verifyMutation.isPending || resendMutation.isPending;

  const handleResendOtp = async () => {
    setFormError(null);
    setResendNotice(null);
    form.clearErrors('code');

    try {
      await resendMutation.mutateAsync(lookupRequest);
      const sentAt = Date.now();
      onCodeResent(sentAt);
      onStartCountdown(LOOKUP_OTP_COOLDOWN_SECONDS);
      form.resetField('code');
      // Generic confirmation: never reveal whether any booking exists for this email.
      setResendNotice(
        t('If eligible, a new 6-digit verification code has been requested. Check your inbox.'),
      );
    } catch (error) {
      if (isRateLimitError(error)) {
        const seconds = resendCooldownSeconds(error, lastSentAt, Date.now());
        if (seconds !== undefined) {
          onStartCountdown(seconds);
          setFormError(
            t('You can request a new code in {{count}} second.', { ns: 'common', count: seconds }),
          );
          return;
        }
      }
      setFormError(getErrorMessage(error));
    }
  };

  const onSubmit = async (values: LookupVerifyFormValues) => {
    setFormError(null);
    setResendNotice(null);

    try {
      const response = await verifyMutation.mutateAsync({
        email: lookupRequest.email,
        code: values.code,
      });
      onVerified({ expiresAt: response.data?.expiresAt ?? null });
    } catch (error) {
      if (isRateLimitError(error)) {
        if (error.retryAfterSeconds !== undefined) {
          onStartCountdown(error.retryAfterSeconds);
        }
        setFormError(getErrorMessage(error));
        return;
      }

      if (isLookupOtpFieldError(error)) {
        form.setError('code', {
          message: getLookupOtpErrorMessage(error, getErrorMessage(error)),
        });
        return;
      }

      const fieldErrors = toFieldErrors(error);
      if (fieldErrors.code) {
        form.setError('code', { message: fieldErrors.code });
        return;
      }

      if (error instanceof ApiError && error.status === 401) {
        setFormError(t('This verification code has expired. Request a new code or start over.'));
        return;
      }

      setFormError(getErrorMessage(error));
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-2xl font-extrabold tracking-tight text-foreground outline-none sm:text-3xl"
        >
          {t('Enter verification code')}
        </h1>

        {/* Generic pre-verification message: never reveal whether any order exists */}
        <Alert variant="info">
          <InfoIcon className="text-primary" aria-hidden="true" />
          <AlertDescription className="min-w-0 space-y-1 break-words">
            <p>
              <Trans
                ns="booking"
                i18nKey="If guest bookings exist for <email>{{email}}</email>, we sent a 6-digit verification code. It expires in {{minutes}} minutes (up to {{attempts}} attempts)."
                values={{
                  email: lookupRequest.email,
                  minutes: LOOKUP_OTP_VALIDITY_MINUTES,
                  attempts: LOOKUP_MAX_OTP_ATTEMPTS,
                }}
                components={{ email: <strong className="font-semibold text-foreground" /> }}
              />
            </p>
            {lookupRequest.bookingCode && (
              <p className="text-xs text-muted-foreground">
                {t('Optional filter:')}{' '}
                <span className="font-mono font-semibold text-foreground">
                  {lookupRequest.bookingCode}
                </span>
              </p>
            )}
          </AlertDescription>
        </Alert>
      </div>

      {formError && (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{formError}</AlertDescription>
        </Alert>
      )}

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
                    onClick={() => void handleResendOtp()}
                  >
                    {resendMutation.isPending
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
                    disabled={verifyMutation.isPending}
                    autoFocus
                    aria-label={t('Verification code')}
                    digitLabel={t('Digit')}
                    className="grid w-full grid-cols-6 gap-1.5 sm:flex sm:gap-2 [&>input]:h-11 [&>input]:w-full sm:[&>input]:size-12"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            className="w-full tracking-[0.5px] uppercase"
            disabled={verifyMutation.isPending}
            aria-busy={verifyMutation.isPending || undefined}
          >
            {verifyMutation.isPending && (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            )}
            {verifyMutation.isPending ? t('Verifying...') : t('Verify & view bookings')}
          </Button>
        </form>
      </Form>

      <div className="border-t border-border pt-4 text-center">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isBusy}
          onClick={onStartOver}
          className="text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" aria-hidden="true" />
          {t('Change email or start over')}
        </Button>
      </div>
    </div>
  );
}
