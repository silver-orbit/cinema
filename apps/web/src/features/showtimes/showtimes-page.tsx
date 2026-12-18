import { Container, headerOffset } from '@/components/layout/container';
import { ScreeningSelector } from '@/features/showtimes/screening-selector/screening-selector';
import { cn } from '@/lib/cn';

export function ShowtimesPage() {
  return (
    <Container className={cn(headerOffset, 'pb-16')}>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground">Showtimes</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Find screenings across all CTS Cinema locations by day, cinema and time of day.
          </p>
        </div>
        <ScreeningSelector timeFilter />
      </div>
    </Container>
  );
}
