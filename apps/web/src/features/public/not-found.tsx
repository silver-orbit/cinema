import { ErrorPage } from '@/features/public/error-page';

export function NotFound() {
  return (
    <ErrorPage
      code="404"
      title="Page Not Found"
      description="The page you are looking for does not exist or has been moved."
    />
  );
}
