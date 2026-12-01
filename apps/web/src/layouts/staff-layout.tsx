import { Link, Outlet } from 'react-router';

export function StaffLayout() {
  return (
    <>
      <header className="flex items-center justify-between border-b px-4 py-3">
        <h1 className="text-lg font-semibold">Ticket Check-In</h1>
        <Link to="/" className="text-sm underline">
          Back to Home
        </Link>
      </header>
      <main className="p-4">
        <Outlet />
      </main>
    </>
  );
}
