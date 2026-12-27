import { CheckCircle2, Clock, CreditCard, RefreshCw, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';
import type { CheckoutPhase } from './checkout.state';

const PHASE_META: Record<CheckoutPhase, { label: string; className: string; icon: typeof Clock }> =
  {
    pending: {
      label: tKey('Pending review', 'booking'),
      className: 'border-primary/30 bg-primary/15 text-primary',
      icon: Clock,
    },
    pending_payment_active: {
      label: tKey('Awaiting payment', 'booking'),
      className: 'border-sky-400/35 bg-sky-500/15 text-sky-300',
      icon: CreditCard,
    },
    pending_payment_reconciling: {
      label: tKey('Verifying payment', 'booking'),
      className: 'border-warning/40 bg-warning/15 text-warning',
      icon: RefreshCw,
    },
    paid: {
      label: tKey('Paid', 'booking'),
      className: 'border-success/40 bg-success/15 text-success',
      icon: CheckCircle2,
    },
    expired: {
      label: tKey('Expired', 'booking'),
      className: 'border-error/30 bg-destructive/15 text-error',
      icon: XCircle,
    },
    cancelled: {
      label: tKey('Cancelled', 'booking'),
      className: 'border-white/15 bg-white/10 text-muted-foreground',
      icon: XCircle,
    },
  };

export function CheckoutStatusBadge({
  phase,
  className,
}: {
  phase: CheckoutPhase;
  className?: string;
}) {
  const { t } = useTranslation('booking');
  const { label, className: tone, icon: Icon } = PHASE_META[phase];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tracking-wide',
        tone,
        className,
      )}
    >
      <Icon
        className={cn(
          'size-3.5 shrink-0',
          phase === 'pending_payment_reconciling' && 'animate-spin',
        )}
        aria-hidden="true"
      />
      {t(label)}
    </span>
  );
}
