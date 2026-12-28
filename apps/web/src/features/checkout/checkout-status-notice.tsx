import { AlertCircle, CheckCircle2, Info, RefreshCw, TicketCheck } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import type { CheckoutResponseData } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatDate, formatTime } from '@/lib/format';
import type { PayosReturnHint } from './checkout.navigation';
import type { CheckoutPhase, TicketState } from './checkout.state';

export function CheckoutStatusNotice({
  phase,
  checkout,
  payosHint,
  ticketState = 'unknown',
  ticketPollSlow = false,
  ticketsPath = null,
  onCheckTickets,
  isFetching = false,
}: {
  phase: CheckoutPhase;
  checkout: CheckoutResponseData;
  payosHint: PayosReturnHint | null;
  ticketState?: TicketState;
  ticketPollSlow?: boolean;
  /** Set when the signed-in customer can open their tickets page. */
  ticketsPath?: string | null;
  onCheckTickets?: () => void;
  isFetching?: boolean;
}) {
  const { t } = useTranslation('booking');
  if (phase === 'paid') {
    if (ticketState === 'ready') {
      return (
        <Alert variant="info" className="border-success/35 bg-success/10 text-success">
          <TicketCheck aria-hidden="true" />
          <AlertTitle>{t('Your tickets are ready')}</AlertTitle>
          <AlertDescription className="text-soft-foreground">
            <p>
              <Trans
                ns="booking"
                i18nKey="Payment has been verified and your tickets were issued for booking code <strong>{{code}}</strong>."
                values={{ code: checkout.bookingCode }}
                components={{ strong: <strong className="font-mono text-foreground" /> }}
              />
              {ticketsPath === null && ` ${t('Use your booking code to look up your tickets.')}`}
            </p>
          </AlertDescription>
        </Alert>
      );
    }

    if (ticketState === 'preparing') {
      return (
        <Alert variant="info">
          <RefreshCw aria-hidden="true" />
          <AlertTitle>{t('Payment confirmed. Preparing your tickets')}</AlertTitle>
          <AlertDescription className="text-soft-foreground">
            <p>
              <Trans
                ns="booking"
                i18nKey="Your payment was verified by our server. Tickets for booking code <strong>{{code}}</strong> are being issued now and will appear here shortly."
                values={{ code: checkout.bookingCode }}
                components={{ strong: <strong className="font-mono text-foreground" /> }}
              />
            </p>
            {ticketPollSlow && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p>{t('This is taking longer than usual.')}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onCheckTickets}
                  disabled={isFetching}
                >
                  {isFetching && <RefreshCw className="size-3.5 animate-spin" aria-hidden="true" />}
                  {t('Check again')}
                </Button>
              </div>
            )}
          </AlertDescription>
        </Alert>
      );
    }

    return (
      <Alert variant="info" className="border-success/35 bg-success/10 text-success">
        <CheckCircle2 aria-hidden="true" />
        <AlertTitle>{t('Booking confirmed')}</AlertTitle>
        <AlertDescription className="text-soft-foreground">
          <p>
            <Trans
              ns="booking"
              i18nKey="Payment has been verified by our server. Your QR tickets for booking code <strong>{{code}}</strong> will appear here once issued so you can head straight to the screening room. Visit the counter only if you need concessions or paper tickets."
              values={{ code: checkout.bookingCode }}
              components={{ strong: <strong className="font-mono text-foreground" /> }}
            />
          </p>
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'expired') {
    return (
      <Alert variant="warning">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>{t('This order has expired')}</AlertTitle>
        <AlertDescription>
          {t(
            'The reservation window ended on {{date}} at {{time}}. Actions are locked and no replacement order was created automatically. If you already transferred money, contact the cinema before paying again.',
            { date: formatDate(checkout.expiresAt), time: formatTime(checkout.expiresAt) },
          )}
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'cancelled') {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>{t('This order was cancelled')}</AlertTitle>
        <AlertDescription>
          {t(
            'Your seats were released back to the screening. You can choose seats again whenever you are ready.',
          )}
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_reconciling') {
    return (
      <Alert variant="warning">
        <RefreshCw className="animate-spin" aria-hidden="true" />
        <AlertTitle>{t('Checking payment status')}</AlertTitle>
        <AlertDescription>
          {payosHint === 'return'
            ? t(
                'We received your return from the payment page and are still waiting for server verification.',
              )
            : t('Checkout has closed.')}{' '}
          {t(
            'We are reconciling any payment already submitted until {{time}}. Do not start a new payment while verification is in progress.',
            { time: formatTime(checkout.expiresAt) },
          )}
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_active' && payosHint === 'return') {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>{t('Returned from the payment page')}</AlertTitle>
        <AlertDescription>
          {t(
            'Your payment has not been confirmed by our server yet. Wait a moment or click Refresh status to check again, or return to the payment page if you have not finished paying.',
          )}
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_active' && payosHint === 'cancel') {
    return (
      <Alert variant="warning">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>{t('Payment was not completed on the payment page')}</AlertTitle>
        <AlertDescription>
          {t(
            'Your order is still open while awaiting payment. You can continue to the payment page before checkout closes, refresh to check the latest server status, or cancel the order to release your seats.',
          )}
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending' && payosHint !== null) {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>{t('Server status loaded')}</AlertTitle>
        <AlertDescription>
          {t('This order has not been paid yet. Review your bill and confirm when ready to pay.')}
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}
