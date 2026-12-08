import { Container, headerOffset } from '@/components/layout/container';
import { cn } from '@/lib/cn';

// Placeholder: the sign-in form lands with the auth module in Sprint 1.
export function Login() {
  return (
    <Container className={cn(headerOffset, 'pb-10')}>
      <h1 className="text-2xl font-semibold">Sign In</h1>
    </Container>
  );
}
