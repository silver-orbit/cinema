import { Link, Outlet } from 'react-router';

export function AdminLayout() {
  return (
    <>
      <header className="flex items-center justify-between border-b px-4 py-3">
        <h1 className="text-lg font-semibold">Cinema Administration</h1>
        <Link to="/" className="text-sm underline">
          Back to Home
        </Link>
      </header>
      <main className="p-6">
        <Outlet />
      </main>
    </>
  );
}
