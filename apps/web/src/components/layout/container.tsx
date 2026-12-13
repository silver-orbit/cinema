import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

/** Top padding that clears the overlay site header (header is 85px at lg). */
export const headerOffset = 'pt-24 lg:pt-[105px]';

export function Container({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('mx-auto w-full max-w-[1440px] px-4 md:px-6 lg:px-12', className)}
      {...props}
    />
  );
}
