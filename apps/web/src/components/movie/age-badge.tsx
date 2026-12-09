import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import type { AgeRating } from '@/features/public/home.mock';
import { cn } from '@/lib/cn';

const ageBadgeVariants = cva(
  'inline-flex items-center rounded-sm px-2 py-0.5 text-[10px] leading-[15px] font-bold tracking-wide whitespace-nowrap',
  {
    variants: {
      rating: {
        P: 'bg-age-p/90 text-foreground',
        K: 'bg-age-k/90 text-foreground',
        T13: 'bg-age-t13/95 text-primary-foreground',
        T16: 'bg-age-t16/90 text-foreground',
        T18: 'bg-age-t18/90 text-foreground',
      },
    },
    defaultVariants: { rating: 'P' },
  },
);

type AgeBadgeProps = Omit<ComponentProps<'span'>, 'children'> &
  VariantProps<typeof ageBadgeVariants> & {
    rating: AgeRating;
  };

export function AgeBadge({ rating, className, ...props }: AgeBadgeProps) {
  return (
    <span className={cn(ageBadgeVariants({ rating }), className)} {...props}>
      {rating}
    </span>
  );
}
