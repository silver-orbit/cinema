import { CinemaAdminStatus } from '@/api/generated/model';
import { cn } from '@/lib/cn';

const STATUS_STYLES: Record<CinemaAdminStatus, { label: string; className: string }> = {
  [CinemaAdminStatus.draft]: {
    label: 'Draft',
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  [CinemaAdminStatus.active]: {
    label: 'Active',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  [CinemaAdminStatus.inactive]: {
    label: 'Inactive',
    className: 'border-orange-500/30 bg-orange-500/15 text-orange-300',
  },
  [CinemaAdminStatus.closed]: {
    label: 'Closed',
    className: 'border-border bg-white/5 text-muted-foreground',
  },
};

export function CinemaStatusBadge({
  status,
  className,
}: {
  status: CinemaAdminStatus;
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
