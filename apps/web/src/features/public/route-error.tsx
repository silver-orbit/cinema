import { isRouteErrorResponse, useRouteError } from 'react-router';
import { ErrorPage } from '@/features/public/error-page';
import { SiteLogo } from '@/layouts/site-logo';

/** Shown when a route throws or fails to load. Renders without the site layout. */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <div className="relative flex min-h-dvh flex-col">
      <header className="absolute inset-x-0 top-0 z-40 h-16 lg:h-[85px]">
        <div className="mx-auto flex h-full max-w-[1840px] items-center px-4 md:px-6 lg:px-10">
          <SiteLogo />
        </div>
      </header>
      <main className="flex flex-1 flex-col">
        <ErrorPage
          code={notFound ? '404' : '500'}
          title={notFound ? 'Page Not Found' : 'Something Went Wrong'}
          description={
            notFound
              ? 'The page you are looking for does not exist or has been moved.'
              : 'An unexpected error occurred. Please try again.'
          }
        />
      </main>
    </div>
  );
}
