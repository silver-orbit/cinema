import { MovieAdminStatus } from '@/api/generated/model';
import { useTranslation } from 'react-i18next';
import { tKey } from '@/i18n';
import { cn } from '@/lib/cn';

const STATUS_STYLES: Record<MovieAdminStatus, { label: string; className: string }> = {
  [MovieAdminStatus.draft]: {
    label: tKey('Draft', 'admin'),
    className: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  },
  [MovieAdminStatus.published]: {
    label: tKey('Published', 'admin'),
    className: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  },
  [MovieAdminStatus.archived]: {
    label: tKey('Archived', 'admin'),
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
