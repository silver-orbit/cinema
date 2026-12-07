import { Link } from 'react-router';

export function NotFound() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Page Not Found</h1>
      <Link to="/" className="mt-3 inline-block text-primary underline">
        Back to Home
      </Link>
    </>
  );
}
