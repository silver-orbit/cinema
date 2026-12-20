import { AlertCircle, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import type { CheckoutResponseData } from '@/api/generated/model';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { formatDate, formatTime } from '@/lib/format';
import type { PayosReturnHint } from './checkout.navigation';
import type { CheckoutPhase } from './checkout.state';

export function CheckoutStatusNotice({
  phase,
  checkout,
  payosHint,
}: {
  phase: CheckoutPhase;
  checkout: CheckoutResponseData;
  payosHint: PayosReturnHint | null;
}) {
  if (phase === 'paid') {
    return (
      <Alert variant="info" className="border-success/35 bg-success/10 text-success">
        <CheckCircle2 aria-hidden="true" />
        <AlertTitle>Booking confirmed</AlertTitle>
        <AlertDescription className="text-soft-foreground">
          <p>
            Payment has been verified by our server. Show booking code{' '}
            <strong className="font-mono text-foreground">{checkout.bookingCode}</strong> at the
            cinema counter to collect your tickets and concessions.
          </p>
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'expired') {
    return (
      <Alert variant="warning">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>This order has expired</AlertTitle>
        <AlertDescription>
          The reservation window ended on {formatDate(checkout.expiresAt)} at{' '}
          {formatTime(checkout.expiresAt)}. Actions are locked and no replacement order was created
          automatically. Select seats again to start a new booking.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'cancelled') {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>This order was cancelled</AlertTitle>
        <AlertDescription>
          Your seats were released back to the screening. You can choose seats again whenever you
          are ready.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_reconciling') {
    return (
      <Alert variant="warning">
        <RefreshCw className="animate-spin" aria-hidden="true" />
        <AlertTitle>Payment link expired — verifying status</AlertTitle>
        <AlertDescription>
          {payosHint === 'return'
            ? 'We received your return from PayOS and are still waiting for server verification. '
            : 'The PayOS payment link has expired. '}
          We are reconciling any payment already submitted until {formatTime(checkout.expiresAt)}.
          Do not start a new payment while verification is in progress.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_active' && payosHint === 'return') {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>Returned from PayOS — awaiting server confirmation</AlertTitle>
        <AlertDescription>
          Your payment has not been confirmed by our server yet. Wait a moment or click Refresh
          status to check again, or continue to PayOS if you have not finished paying.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending_payment_active' && payosHint === 'cancel') {
    return (
      <Alert variant="warning">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>Payment was not completed on PayOS</AlertTitle>
        <AlertDescription>
          Your order is still locked while awaiting payment. You can continue to PayOS before the
          payment link expires, or refresh to check the latest server status.
        </AlertDescription>
      </Alert>
    );
  }

  if (phase === 'pending' && payosHint !== null) {
    return (
      <Alert variant="info">
        <Info aria-hidden="true" />
        <AlertTitle>Server status loaded</AlertTitle>
        <AlertDescription>
          This order has not been paid yet. Review your bill and confirm when ready to continue to
          PayOS.
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}
