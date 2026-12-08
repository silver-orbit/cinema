import { Container, headerOffset } from '@/components/layout/container';
import { cn } from '@/lib/cn';

export function Home() {
  return (
    <Container className={cn(headerOffset, 'pb-10')}>
      <h1 className="text-2xl font-semibold">Book Movie Tickets</h1>
    </Container>
  );
}
