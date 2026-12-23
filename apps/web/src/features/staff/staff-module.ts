import type { Role } from '@repo/contracts';
import type { LucideIcon } from 'lucide-react';
import type { RouteObject } from 'react-router';

export type StaffModule = {
  /** Path relative to /staff, e.g. 'counter'. */
  path: string;
  /** Sidebar + overview label. */
  label: string;
  /** One line for the overview card. */
  description: string;
  icon: LucideIcon;
  /** Roles that see the entry and may open the route. */
  roles: readonly Role[];
  lazy: NonNullable<RouteObject['lazy']>;
  /** Nested routes under `/staff/<path>`, e.g. a detail page. */
  children?: RouteObject[];
};
