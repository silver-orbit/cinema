import { Link, Outlet } from 'react-router';

export function AuthLayout() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-4">
      <Link to="/" className="text-xl font-bold text-primary">
        Cinema
      </Link>
      <main className="w-full max-w-sm">
        <Outlet />
      </main>
    </div>
  );
}
