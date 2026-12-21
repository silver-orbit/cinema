import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

type KpiCardProps = {
  label: string;
  value: ReactNode;
  hint?: string;
  isLoading?: boolean;
  className?: string;
};

/** One summary metric card for admin dashboard pages. */
export function KpiCard({ label, value, hint, isLoading, className }: KpiCardProps) {
  return (
    <div
      aria-busy={isLoading || undefined}
      className={cn('rounded-xl border border-white/10 bg-surface p-4', className)}
    >
      <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
        {label}
      </p>
      {isLoading ? (
        <Skeleton className="mt-2 h-7 w-20" />
      ) : (
        <p className="mt-1.5 text-2xl font-extrabold tracking-tight text-foreground">{value}</p>
      )}
      {hint && !isLoading ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
