import { isRouteErrorResponse, Link, useRouteError } from 'react-router';

/** Shown when a route throws or fails to load. */
export function RouteError() {
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6">
      <h1 className="text-2xl font-semibold">
        {notFound ? 'Page Not Found' : 'Something Went Wrong'}
      </h1>
      <Link to="/" className="mt-3 inline-block text-red-600 underline">
        Back to Home
      </Link>
    </main>
  );
}
