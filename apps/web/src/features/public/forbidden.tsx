import { ErrorPage } from '@/features/public/error-page';

export function Forbidden() {
  return (
    <ErrorPage
      code="403"
      title="Access Denied"
      description="You do not have permission to view this page."
    />
  );
}
