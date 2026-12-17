import { can, type Permission, type Role } from '@repo/contracts';
import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { PageLoading } from '@/components/page-loading';
import { loginPath } from '@/features/auth/return-to';
import { useSession } from '@/features/auth/session';

type RequireAuthProps = {
  permission?: Permission;
  /** Grants access when the user has at least one of these permissions. */
  anyPermission?: readonly Permission[];
  roles?: readonly Role[];
  /** Shown while the session is loading. Defaults to `PageLoading`. */
  fallback?: ReactNode;
  children?: ReactNode;
};

/** Route guard: waits for the session, redirects to /login or /403 as needed. */
export function RequireAuth({
  permission,
  anyPermission,
  roles,
  fallback = <PageLoading />,
  children,
}: RequireAuthProps) {
  const { user, status } = useSession();
  const location = useLocation();

  if (status === 'loading') return fallback;
  if (status === 'unauthenticated' || !user) {
    return <Navigate replace to={loginPath(location.pathname + location.search)} />;
  }
  const missingAny = anyPermission && !anyPermission.some((p) => can(user.role, p));
  if (
    (roles && !roles.includes(user.role)) ||
    (permission && !can(user.role, permission)) ||
    missingAny
  ) {
    return <Navigate replace to="/403" />;
  }
  return children ?? <Outlet />;
}
