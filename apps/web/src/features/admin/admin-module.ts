import type { Permission, Role } from '@repo/contracts';
import type { LucideIcon } from 'lucide-react';
import type { RouteObject } from 'react-router';

export type AdminModule = {
  /** Path relative to /admin, e.g. 'seat-types'. */
  path: string;
  /** Sidebar + overview label. */
  label: string;
  /** One line for the overview card. */
  description: string;
  icon: LucideIcon;
  /** Read permission that grants the page. */
  permission: Permission;
  /** Optional role allow-list on top of `permission` (e.g. manager/admin only). */
  roles?: readonly Role[];
  lazy: NonNullable<RouteObject['lazy']>;
  /** Nested routes under `/admin/<path>` guarded by the same permission. */
  children?: RouteObject[];
};

/** A guarded admin page without a sidebar/overview entry, e.g. a detail editor. */
export type AdminRoute = {
  path: string;
  /** Topbar title. */
  label: string;
  permission: Permission;
  /** Optional role allow-list on top of `permission`. */
  roles?: readonly Role[];
  lazy: NonNullable<RouteObject['lazy']>;
};
