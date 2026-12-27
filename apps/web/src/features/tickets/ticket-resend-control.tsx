import { CheckCircle2Icon, Loader2Icon, MailIcon, OctagonXIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/api/client';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useCountdown } from '@/hooks/use-countdown';
import { generateIdempotencyKey, getTicketResendErrorMessage } from './ticket-format';

const DEFAULT_TICKET_RESEND_COOLDOWN_SECONDS = 60;

export type TicketResendControlProps = {
  orderId: string;
  canResend: boolean;
  onResend: (idempotencyKey: string) => Promise<{ requestId?: string } | void>;
  onSessionExpired?: () => void;
  disabled?: boolean;
};

type ResendUiState = {
  forOrderId: string;
  pendingKey: string | null;
  isSending: boolean;
  acceptedNotice: string | null;
  errorMessage: string | null;
};

function initialResendState(orderId: string): ResendUiState {
  return {
    forOrderId: orderId,
    pendingKey: null,
    isSending: false,
    acceptedNotice: null,
    errorMessage: null,
  };
}

/**
 * Standalone ticket email resend control shared by checkout (#230), guest lookup (#232),
 * and customer order detail (#234).
 * - Never accepts a new destination email: Core always sends to the booking's snapshot email.
 * - Reuses one lowercase UUID `Idempotency-Key` across retries of a failed/timed-out attempt,
 *   and mints a new UUID for each subsequent user-initiated resend after acceptance.
 */
export function TicketResendControl({
  orderId,
  canResend,
  onResend,
  onSessionExpired,
  disabled = false,
}: TicketResendControlProps) {
  const { t } = useTranslation(['booking', 'common']);
  const activeOrderRef = useRef(orderId);
  const inFlightRef = useRef(false);
  const [rawState, setRawState] = useState<ResendUiState>(() => initialResendState(orderId));
  const [cooldownOrderId, setCooldownOrderId] = useState(orderId);
  const { remaining, isRunning, start, reset } = useCountdown();

  useEffect(() => {
    activeOrderRef.current = orderId;
    inFlightRef.current = false;
    return () => {
      reset();
    };
  }, [orderId, canResend, reset]);

  if (!canResend) {
    return null;
  }

  // Scope all resend feedback and pending idempotency keys strictly to the current orderId.
  const state = rawState.forOrderId === orderId ? rawState : initialResendState(orderId);
  const isCooldownActive = isRunning && cooldownOrderId === orderId;

  const handleClick = async () => {
    if (inFlightRef.current || state.isSending || isCooldownActive || disabled) return;

    const currentOrderId = orderId;
    const key = state.pendingKey ?? generateIdempotencyKey();
    inFlightRef.current = true;

    setRawState({
      forOrderId: currentOrderId,
      pendingKey: key,
      isSending: true,
      acceptedNotice: null,
      errorMessage: null,
    });

    try {
      await onResend(key);
      if (activeOrderRef.current !== currentOrderId) return;

      // Accepted (202): clear the pending key so the next user-initiated resend uses a new UUID.
      setRawState({
        forOrderId: currentOrderId,
        pendingKey: null,
        isSending: false,
        acceptedNotice: t(
          'Ticket resend request accepted. Your electronic tickets will be emailed to the booking address shortly.',
        ),
        errorMessage: null,
      });
      setCooldownOrderId(currentOrderId);
      start(DEFAULT_TICKET_RESEND_COOLDOWN_SECONDS);
    } catch (error) {
      if (activeOrderRef.current !== currentOrderId) return;

      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setRawState({
          forOrderId: currentOrderId,
          pendingKey: null,
          isSending: false,
          acceptedNotice: null,
          errorMessage: getTicketResendErrorMessage(error),
        });
        onSessionExpired?.();
        return;
      }

      if (error instanceof ApiError && error.status === 429) {
        // Rate limit prevented queueing; clear key so a fresh request runs after cooldown.
        setRawState({
          forOrderId: currentOrderId,
          pendingKey: null,
          isSending: false,
          acceptedNotice: null,
          errorMessage: getTicketResendErrorMessage(error),
        });
        if (error.retryAfterSeconds !== undefined) {
          setCooldownOrderId(currentOrderId);
          start(error.retryAfterSeconds);
        }
        return;
      }

      // Keep `pendingKey` for network / timeout / 5xx errors so retrying reuses the exact same key.
      setRawState({
        forOrderId: currentOrderId,
        pendingKey: key,
        isSending: false,
        acceptedNotice: null,
        errorMessage: getTicketResendErrorMessage(error),
      });
    } finally {
      if (activeOrderRef.current === currentOrderId) {
        inFlightRef.current = false;
      }
    }
  };

  return (
    <div className="space-y-3 border-t border-white/10 pt-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-foreground">
            {t('Need another copy by email?')}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(
              'Resends your existing electronic tickets to the email address saved on this booking.',
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={disabled || state.isSending || isCooldownActive}
          aria-busy={state.isSending || undefined}
          onClick={() => void handleClick()}
          className="shrink-0"
        >
          {state.isSending ? (
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <MailIcon className="size-4" aria-hidden="true" />
          )}
          {state.isSending
            ? t('Sending request...')
            : isCooldownActive
              ? t('Resend tickets ({{seconds}}s)', { seconds: remaining })
              : state.errorMessage && state.pendingKey
                ? t('Retry resend tickets')
                : t('Resend tickets')}
        </Button>
      </div>

      {state.acceptedNotice && (
        <Alert variant="info" className="border-success/35 bg-success/10 text-success">
          <CheckCircle2Icon aria-hidden="true" />
          <AlertDescription className="text-soft-foreground">
            {state.acceptedNotice}
          </AlertDescription>
        </Alert>
      )}

      {state.errorMessage && (
        <Alert variant="error">
          <OctagonXIcon aria-hidden="true" />
          <AlertDescription className="text-error">{state.errorMessage}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
