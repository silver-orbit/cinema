import { zodResolver } from '@hookform/resolvers/zod';
import type { BookingLookup } from '@repo/contracts';
import {
  AlertTriangleIcon,
  InfoIcon,
  Loader2Icon,
  MailIcon,
  OctagonXIcon,
  TicketIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { useSession } from '@/features/auth/session';
import { useCountdown } from '@/hooks/use-countdown';
import { useRequestGuestBookingLookup } from './booking-lookup.api';
import {
  isRateLimitError,
  lookupRequestFormSchema,
  toBookingLookupPayload,
  type LookupRequestFormInput,
  type LookupRequestFormValues,
} from './booking-lookup.schema';

type BookingLookupRequestStepProps = {
  initialEmail?: string;
  sessionExpiredNotice?: string | null;
  onCodeRequested: (payload: BookingLookup) => void;
};

export function BookingLookupRequestStep({
  initialEmail = '',
  sessionExpiredNotice = null,
  onCodeRequested,
}: BookingLookupRequestStepProps) {
  const { t } = useTranslation(['account', 'common']);
  const { user, status } = useSession();
  const [formError, setFormError] = useState<string | null>(null);
  const requestMutation = useRequestGuestBookingLookup();
  const { remaining, isRunning, start: startCountdown } = useCountdown();

  const form = useForm<LookupRequestFormInput, unknown, LookupRequestFormValues>({
    resolver: zodResolver(lookupRequestFormSchema),
    defaultValues: {
      email: initialEmail,
      bookingCode: '',
    },
  });

  const onSubmit = async (values: LookupRequestFormValues) => {
    setFormError(null);
    const payload = toBookingLookupPayload(values);
    try {
      await requestMutation.mutateAsync(payload);
      onCodeRequested(payload);
    } catch (error) {
      const fieldErrors = toFieldErrors(error);
      let appliedFieldError = false;
      for (const field of ['email', 'bookingCode'] as const) {
        if (fieldErrors[field]) {
          form.setError(field, { message: fieldErrors[field] });
          appliedFieldError = true;
        }
      }
      if (!appliedFieldError) {
        setFormError(getErrorMessage(error));
        if (isRateLimitError(error) && error.retryAfterSeconds) {
          startCountdown(error.retryAfterSeconds);
        }
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
          <TicketIcon className="size-3.5" aria-hidden="true" />
          {t('Guest ticket lookup')}
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          {t('Find your guest bookings')}
        </h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t(
            'Enter the email address you used at guest checkout. We will send a 6-digit verification code so you can view your bookings and electronic tickets from any browser.',
          )}
        </p>
      </div>

      {sessionExpiredNotice && (
        <Alert variant="warning">
          <AlertTriangleIcon aria-hidden="true" />
          <AlertTitle>{t('Verification session expired')}</AlertTitle>
          <AlertDescription>{sessionExpiredNotice}</AlertDescription>
        </Alert>
      )}

      {status === 'authenticated' && user?.role === 'customer' && (
        <Alert variant="info">
          <InfoIcon className="text-primary" aria-hidden="true" />
          <AlertDescription>
            <Trans
              ns="account"
              i18nKey="This form only looks up guest bookings made without signing in. Bookings placed with your customer account are managed separately under <accountLink>your account</accountLink>."
              components={{
                accountLink: (
                  <Link
                    to="/account/orders"
                    className="font-semibold text-primary underline underline-offset-4"
                  />
                ),
              }}
            />
          </AlertDescription>
        </Alert>
      )}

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
            name="email"
            render={({ field }) => (
              <FormItem>
                <FormLabel>
                  {t('Booking email')} <span className="text-required">*</span>
                </FormLabel>
                <div className="relative">
                  <MailIcon
                    className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-subtle-foreground"
                    aria-hidden="true"
                  />
                  <FormControl>
                    <Input
                      type="email"
                      autoComplete="email"
                      placeholder="guest@example.com"
                      disabled={requestMutation.isPending}
                      className="pl-10"
                      {...field}
                    />
                  </FormControl>
                </div>
                <FormMessage />
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="bookingCode"
            render={({ field }) => (
              <FormItem>
                <FormLabel>{t('Booking code (optional)')}</FormLabel>
                <FormControl>
                  <Input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    maxLength={16}
                    placeholder={t('e.g. 7KDM3RXN8T')}
                    disabled={requestMutation.isPending}
                    className="font-mono uppercase"
                    {...field}
                    value={field.value ?? ''}
                  />
                </FormControl>
                <FormDescription>
                  {t(
                    'Leave blank to list all guest bookings for this email, or enter a 10-character booking code to jump straight to one booking.',
                  )}
                </FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            className="w-full tracking-[0.5px] uppercase"
            disabled={requestMutation.isPending || isRunning}
            aria-busy={requestMutation.isPending || undefined}
          >
            {requestMutation.isPending && (
              <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            )}
            {requestMutation.isPending
              ? t('Sending verification code...')
              : isRunning
                ? t('Send verification code ({{seconds}}s)', { seconds: remaining })
                : t('Send verification code')}
          </Button>
        </form>
      </Form>
    </div>
  );
}
