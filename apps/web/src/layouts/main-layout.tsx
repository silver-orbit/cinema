import { Link, Outlet } from 'react-router';

export function MainLayout() {
  return (
    <>
      <header className="border-b px-4 py-3">
        <Link to="/" className="text-xl font-bold text-red-600">
          Cinema
        </Link>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">
        <Outlet />
      </main>
    </>
  );
}
