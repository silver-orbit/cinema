import { CheckCircle2, Clock, CreditCard, RefreshCw, XCircle } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { CheckoutPhase } from './checkout.state';

const PHASE_META: Record<CheckoutPhase, { label: string; className: string; icon: typeof Clock }> =
  {
    pending: {
      label: 'Pending review',
      className: 'border-primary/30 bg-primary/15 text-primary',
      icon: Clock,
    },
    pending_payment_active: {
      label: 'Awaiting payment',
      className: 'border-sky-400/35 bg-sky-500/15 text-sky-300',
      icon: CreditCard,
    },
    pending_payment_reconciling: {
      label: 'Verifying payment',
      className: 'border-warning/40 bg-warning/15 text-warning',
      icon: RefreshCw,
    },
    paid: {
      label: 'Paid',
      className: 'border-success/40 bg-success/15 text-success',
      icon: CheckCircle2,
    },
    expired: {
      label: 'Expired',
      className: 'border-error/30 bg-destructive/15 text-error',
      icon: XCircle,
    },
    cancelled: {
      label: 'Cancelled',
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
      {label}
    </span>
  );
}
