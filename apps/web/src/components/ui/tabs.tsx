import * as TabsPrimitive from '@radix-ui/react-tabs';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

export const Tabs = TabsPrimitive.Root;

// Folder tabs: the active tab merges into the panel below (Figma §4.5).
export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('inline-flex items-end gap-1', className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'rounded-t-xl bg-black/60 px-8 py-3.5 text-xs font-bold tracking-[0.6px] text-muted-foreground uppercase backdrop-blur-sm transition-colors disabled:pointer-events-none disabled:opacity-50 data-[state=active]:border data-[state=active]:border-b-0 data-[state=active]:border-border data-[state=active]:bg-surface data-[state=active]:text-foreground data-[state=active]:shadow-md data-[state=active]:backdrop-blur-none',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn(
        'rounded-2xl rounded-tl-none border border-border bg-surface p-8 shadow-2xl',
        className,
      )}
      {...props}
    />
  );
}
