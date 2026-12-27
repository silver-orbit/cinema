import { useTranslation } from 'react-i18next';
import { Container, headerOffset } from '@/components/layout/container';
import { ScreeningSelector } from '@/features/showtimes/screening-selector/screening-selector';
import { cn } from '@/lib/cn';

export function ShowtimesPage() {
  const { t } = useTranslation(['public', 'common']);

  return (
    <Container className={cn(headerOffset, 'pb-16')}>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground">
            {t('Showtimes')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Find screenings across all CVA locations by day, cinema and time of day.')}
          </p>
        </div>
        <ScreeningSelector timeFilter />
      </div>
    </Container>
  );
}
