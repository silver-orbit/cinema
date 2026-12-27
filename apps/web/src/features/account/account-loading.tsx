import { useTranslation } from 'react-i18next';
import { Container, headerOffset } from '@/components/layout/container';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

/** Skeleton placed below the site header while checking the session for /account routes. */
export function AccountLoading() {
  const { t } = useTranslation('public');

  return (
    <Container
      role="status"
      aria-label={t('Loading account')}
      aria-busy="true"
      className={cn(headerOffset, 'pb-12 lg:pb-16')}
    >
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>

        <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:items-start">
          <div className="flex gap-2 rounded-2xl border border-border bg-panel p-2 md:flex-col">
            <Skeleton className="h-10 w-28 rounded-xl md:w-full" />
            <Skeleton className="h-10 w-28 rounded-xl md:w-full" />
          </div>

          <div className="space-y-6 rounded-2xl border border-border bg-panel p-6 sm:p-8">
            <div className="space-y-2">
              <Skeleton className="h-6 w-32" />
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
            <div className="space-y-4 border-t border-border pt-6">
              <Skeleton className="h-14 w-full rounded-xl" />
              <Skeleton className="h-11 w-full rounded-lg" />
              <Skeleton className="h-11 w-full rounded-lg" />
              <Skeleton className="h-11 w-full rounded-lg" />
            </div>
          </div>
        </div>
      </div>
    </Container>
  );
}
