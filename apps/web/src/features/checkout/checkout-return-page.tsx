import { Ticket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useLocation } from 'react-router';
import { Container, headerOffset } from '@/components/layout/container';
import { Button } from '@/components/ui/button';
import { loginPath } from '@/features/auth/return-to';
import { useSession } from '@/features/auth/session';
import { buildCheckoutPath, readPaymentOrder } from './checkout.navigation';

/**
 * PayOS return/cancel landing. PayOS appends only its own params (code, id,
 * cancel, status, orderCode), never a Core orderId, so we map back through
 * the order remembered at confirm time, then replace the entry in history so
 * PayOS params never persist. Status always comes from GET /orders/:id, never
 * from these params or this page; no payment API is called here.
 */
export function CheckoutReturnPage() {
  const { t } = useTranslation('booking');
  const { pathname } = useLocation();
  const session = useSession();
  const hint = pathname.endsWith('/cancel') ? 'cancel' : 'return';
  const storedOrderId = readPaymentOrder();

  if (storedOrderId) {
    return <Navigate to={`${buildCheckoutPath(storedOrderId)}?payment=${hint}`} replace />;
  }

  const isCustomer = session.user?.role === 'customer';

  return (
    <Container
      className={`${headerOffset} flex flex-col items-center gap-4 py-20 text-center sm:py-24`}
    >
      <div className="flex size-14 items-center justify-center rounded-2xl border border-white/10 bg-surface text-primary">
        <Ticket className="size-7" aria-hidden="true" />
      </div>
      <h1 className="text-3xl font-extrabold tracking-tight">
        {t("We couldn't match this payment to an order")}
      </h1>
      <p className="max-w-md text-sm leading-6 text-muted-foreground">
        {t(
          'The payment result is confirmed only by our server. If you just paid, your booking status updates as soon as the transaction is verified. It is never read from this redirect.',
        )}
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
        {isCustomer ? (
          <Button asChild>
            <Link to="/account">{t('My account')}</Link>
          </Button>
        ) : (
          <Button asChild>
            <Link to={loginPath('/')}>{t('Sign in')}</Link>
          </Button>
        )}
        <Button asChild variant="outline">
          <Link to="/movies">{t('Browse movies')}</Link>
        </Button>
      </div>
    </Container>
  );
}
