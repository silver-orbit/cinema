import { useSearchParams } from 'react-router';
import { useAllCinemas } from '@/features/pricing/pricing.queries';
import { useSession } from '@/features/auth/session';

export type WorkingCinema =
  | { mode: 'locked'; cinemaId: string }
  | { mode: 'missing' }
  | { mode: 'select'; cinemaId: string | null };

/**
 * The cinema a staff page operates on. Staff/managers are locked to their own
 * cinema (`cinemaId` param is ignored); admins pick one via `?cinemaId=` so the
 * choice survives reloads and links.
 */
export function useWorkingCinema() {
  const { user } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const cinemasQuery = useAllCinemas();
  const cinemas = cinemasQuery.data ?? [];

  const select = (cinemaId: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('cinemaId', cinemaId);
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  };

  const working: WorkingCinema =
    user?.role === 'admin'
      ? { mode: 'select', cinemaId: searchParams.get('cinemaId') }
      : user?.cinemaId
        ? { mode: 'locked', cinemaId: user.cinemaId }
        : { mode: 'missing' };

  const cinemaId = working.mode === 'missing' ? null : working.cinemaId;
  const cinemaName = cinemaId ? (cinemas.find((c) => c.id === cinemaId)?.name ?? null) : null;

  return { working, cinemaId, cinemaName, cinemas, cinemasQuery, select };
}
