import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

const genreTagVariants = cva('inline-flex items-center whitespace-nowrap text-muted-foreground', {
  variants: {
    variant: {
      card: 'rounded-sm bg-surface-2 px-1.5 py-0.5 text-[11px] leading-[16.5px]',
      hero: 'rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-xs leading-4',
    },
  },
  defaultVariants: { variant: 'card' },
});

type GenreTagProps = ComponentProps<'span'> & VariantProps<typeof genreTagVariants>;

export function GenreTag({ variant, className, ...props }: GenreTagProps) {
  return <span className={cn(genreTagVariants({ variant }), className)} {...props} />;
}
