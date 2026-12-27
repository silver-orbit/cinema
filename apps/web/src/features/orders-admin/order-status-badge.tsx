import { useTranslation } from 'react-i18next';
import type { AdminOrderRowDtoStatus } from '@/api/generated/model';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';

const STATUS_STYLES: Record<AdminOrderRowDtoStatus, { label: string; className: string }> = {
  pending: {
    label: tKey('Pending', 'admin'),
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  pending_payment: {
    label: tKey('Awaiting payment', 'admin'),
    className: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  },
  paid: {
    label: tKey('Paid', 'admin'),
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  expired: {
    label: tKey('Expired', 'admin'),
    className: 'border-orange-500/30 bg-orange-500/15 text-orange-300',
  },
  cancelled: {
    label: tKey('Cancelled', 'admin'),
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
  const { t } = useTranslation('admin');
  const cfg = STATUS_STYLES[status];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        cfg.className,
        className,
      )}
    >
      {t(cfg.label)}
    </span>
  );
}
