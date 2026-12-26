import type { ChatCinema } from '@repo/contracts';
import { ChevronRight, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';
import { cardSurface } from './card-surface';

export function CinemaCards({ cinemas }: { cinemas: ChatCinema[] }) {
  return (
    <ul className="grid gap-2 @xl:grid-cols-2">
      {cinemas.map((cinema) => (
        <li key={cinema.id}>
          <CinemaCard cinema={cinema} />
        </li>
      ))}
    </ul>
  );
}

function CinemaCard({ cinema }: { cinema: ChatCinema }) {
  return (
    <Link
      to={`/cinemas/${cinema.slug}`}
      className={cn(
        cardSurface,
        'group flex items-center gap-3 p-3 transition-colors hover:border-primary/40',
      )}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
        <MapPin className="size-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold group-hover:text-primary">
          {cinema.name}
        </span>
        <span className="block truncate text-xs text-faint-foreground">
          {cinema.streetAddress}, {cinema.ward}, {cinema.province}
        </span>
      </span>
      <ChevronRight className="size-4 text-faint-foreground" />
    </Link>
  );
}
