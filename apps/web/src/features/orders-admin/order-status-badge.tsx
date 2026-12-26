import type { AdminOrderRowDtoStatus } from '@/api/generated/model';
import { cn } from '@/lib/cn';

const STATUS_STYLES: Record<AdminOrderRowDtoStatus, { label: string; className: string }> = {
  pending: {
    label: 'Pending',
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  pending_payment: {
    label: 'Awaiting payment',
    className: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  paid: {
    label: 'Paid',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  expired: {
    label: 'Expired',
    className: 'border-orange-500/30 bg-orange-500/15 text-orange-300',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'border-border bg-white/5 text-muted-foreground',
  },
};

export function OrderStatusBadge({
  status,
  className,
}: {
  status: AdminOrderRowDtoStatus;
  className?: string;
}) {
  const cfg = STATUS_STYLES[status];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        cfg.className,
        className,
      )}
    >
      {cfg.label}
    </span>
  );
}
