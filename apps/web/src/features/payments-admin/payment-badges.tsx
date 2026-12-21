import { cn } from '@/lib/cn';
import type { PaymentAttemptStatus, ReconciliationState, RefundStatus } from './payments.fixture';

const PILL = 'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold';

const ATTEMPT: Record<PaymentAttemptStatus, { label: string; className: string }> = {
  pending: { label: 'Pending', className: 'border-amber-500/30 bg-amber-500/15 text-amber-300' },
  succeeded: {
    label: 'Succeeded',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  failed: { label: 'Failed', className: 'border-red-500/30 bg-red-500/15 text-red-300' },
  expired: { label: 'Expired', className: 'border-white/15 bg-white/5 text-muted-foreground' },
  cancelled: { label: 'Cancelled', className: 'border-white/15 bg-white/5 text-muted-foreground' },
};

const RECON: Record<ReconciliationState, { label: string; className: string }> = {
  matched: {
    label: 'Matched',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  late_payment: {
    label: 'Late payment',
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  needs_review: {
    label: 'Needs review',
    className: 'border-red-500/30 bg-red-500/15 text-red-300',
  },
  awaiting_payment: {
    label: 'Awaiting payment',
    className: 'border-white/15 bg-white/5 text-muted-foreground',
  },
};

const REFUND: Record<RefundStatus, { label: string; className: string }> = {
  none: { label: 'No refund', className: 'border-white/15 bg-white/5 text-muted-foreground' },
  requested: {
    label: 'Refund requested',
    className: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  processing: {
    label: 'Refund processing',
    className: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  succeeded: {
    label: 'Refunded',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  failed: { label: 'Refund failed', className: 'border-red-500/30 bg-red-500/15 text-red-300' },
};

export function AttemptStatusBadge({ status }: { status: PaymentAttemptStatus }) {
  const s = ATTEMPT[status];
  return <span className={cn(PILL, s.className)}>{s.label}</span>;
}

export function ReconciliationBadge({ state }: { state: ReconciliationState }) {
  const s = RECON[state];
  return <span className={cn(PILL, s.className)}>{s.label}</span>;
}

export function RefundBadge({ status }: { status: RefundStatus }) {
  const s = REFUND[status];
  return <span className={cn(PILL, s.className)}>{s.label}</span>;
}
