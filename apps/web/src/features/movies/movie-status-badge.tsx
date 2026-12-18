import { MovieAdminStatus } from '@/api/generated/model';
import { cn } from '@/lib/cn';

const STATUS_STYLES: Record<MovieAdminStatus, { label: string; className: string }> = {
  [MovieAdminStatus.draft]: {
    label: 'Draft',
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  [MovieAdminStatus.published]: {
    label: 'Published',
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  [MovieAdminStatus.archived]: {
    label: 'Archived',
    className: 'border-border bg-white/5 text-muted-foreground',
  },
};

export function MovieStatusBadge({
  status,
  className,
}: {
  status: MovieAdminStatus;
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
