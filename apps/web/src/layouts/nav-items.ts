import type { Location } from 'react-router';

export type NavItem =
  | { label: string; to: string; disabled?: false; badge?: string }
  | { label: string; to?: undefined; disabled: true; badge?: string };

/** Shared by the desktop nav and the mobile sheet menu. */
export const navItems: NavItem[] = [
  { label: 'Now Showing', to: '/movies?status=now_showing' },
  { label: 'Coming Soon', to: '/movies?status=coming_soon' },
  { label: 'Showtimes', to: '/showtimes' },
  { label: 'Cinemas', to: '/cinemas' },
  { label: 'Genres', disabled: true },
  { label: 'My Tickets', disabled: true, badge: 'TICKET' },
];

/** Active only when both the pathname and the search string match exactly. */
export function isNavItemActive(
  location: Pick<Location, 'pathname' | 'search'>,
  to: string,
): boolean {
  const queryIndex = to.indexOf('?');
  const toPath = queryIndex === -1 ? to : to.slice(0, queryIndex);
  const toSearch = queryIndex === -1 ? '' : to.slice(queryIndex);
  return location.pathname === toPath && location.search === toSearch;
}
