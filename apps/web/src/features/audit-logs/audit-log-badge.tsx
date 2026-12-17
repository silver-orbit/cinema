import { cva, type VariantProps } from 'class-variance-authority';
import type { AuditLogAction } from '@/api/generated/model';
import { getActionTone } from '@/features/audit-logs/audit-logs.search';
import { cn } from '@/lib/cn';

const actionBadgeVariants = cva(
  'inline-flex items-center rounded-sm px-2 py-0.5 font-mono text-xs font-medium whitespace-nowrap',
  {
    variants: {
      tone: {
        create: 'bg-success/15 text-success',
        update: 'bg-primary/15 text-primary',
        destructive: 'bg-destructive/15 text-error',
      },
    },
    defaultVariants: {
      tone: 'update',
    },
  },
);

type AuditActionBadgeProps = {
  action: AuditLogAction;
  className?: string;
} & Omit<VariantProps<typeof actionBadgeVariants>, 'tone'>;

export function AuditActionBadge({ action, className }: AuditActionBadgeProps) {
  return (
    <span className={cn(actionBadgeVariants({ tone: getActionTone(action) }), className)}>
      {action}
    </span>
  );
}
