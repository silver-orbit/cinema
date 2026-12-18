import { cva } from 'class-variance-authority';
import type { UserAdminRole, UserAdminStatus } from '@/api/generated/model';
import { USER_ROLE_LABELS, USER_STATUS_LABELS } from '@/features/users/users.search';
import { cn } from '@/lib/cn';

const roleBadgeVariants = cva(
  'inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
  {
    variants: {
      role: {
        admin: 'bg-primary/15 text-primary',
        manager: 'bg-age-k/15 text-age-k',
        staff: 'bg-surface-2 text-soft-foreground',
        customer: 'bg-surface text-muted-foreground',
      },
    },
    defaultVariants: {
      role: 'customer',
    },
  },
);

const statusBadgeVariants = cva(
  'inline-flex items-center rounded-sm px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
  {
    variants: {
      status: {
        active: 'bg-success/15 text-success',
        banned: 'bg-destructive/15 text-error',
      },
    },
    defaultVariants: {
      status: 'active',
    },
  },
);

export function UserRoleBadge({ role, className }: { role: UserAdminRole; className?: string }) {
  return (
    <span className={cn(roleBadgeVariants({ role }), className)}>{USER_ROLE_LABELS[role]}</span>
  );
}

export function UserStatusBadge({
  status,
  className,
}: {
  status: UserAdminStatus;
  className?: string;
}) {
  return (
    <span className={cn(statusBadgeVariants({ status }), className)}>
      {USER_STATUS_LABELS[status]}
    </span>
  );
}
