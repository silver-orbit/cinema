import { ForbiddenException, UnauthorizedException } from '@repo/backend';
import { isCinemaRole } from '@repo/contracts';
import type { AuthContext } from './auth-context';

/** Only admins can omit the cinema filter on operational queries. */
export function scopeToCinema(auth: AuthContext): string | undefined {
  if (auth.role === 'admin') return undefined;
  if (!isCinemaRole(auth.role)) throw new ForbiddenException();
  if (!auth.cinemaId) throw new UnauthorizedException();
  return auth.cinemaId;
}

export function inCinemaScope(auth: AuthContext, cinemaId: string): boolean {
  const scope = scopeToCinema(auth);
  return scope === undefined || scope === cinemaId;
}
