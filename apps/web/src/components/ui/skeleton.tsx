import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

/** Placeholder shown while content loads. Hidden from screen readers. */
function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('animate-pulse rounded-md bg-white/10', className)}
      {...props}
    />
  );
}

export { Skeleton };
