import type { Location } from 'react-router';
import { tKey } from '@/i18n';

export type NavItem =
  | { label: string; to: string; disabled?: false; badge?: string }
  | { label: string; to?: undefined; disabled: true; badge?: string };

/** Shared by the desktop nav and the mobile sheet menu. */
export const navItems: NavItem[] = [
  { label: tKey('Now Showing'), to: '/movies?status=now_showing' },
  { label: tKey('Coming Soon'), to: '/movies?status=coming_soon' },
  { label: tKey('Showtimes'), to: '/showtimes' },
  { label: tKey('Cinemas'), to: '/cinemas' },
  { label: tKey('My Tickets'), to: '/tickets' },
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
