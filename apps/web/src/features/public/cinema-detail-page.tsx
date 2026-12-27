import {
  ArrowLeftIcon,
  Building2Icon,
  DoorOpenIcon,
  Loader2Icon,
  MapPinIcon,
  OctagonXIcon,
  PhoneIcon,
  RotateCwIcon,
  TicketIcon,
} from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { useGetCatalogCinema } from '@/api/generated/endpoints/cinemas/cinemas';
import { ErrorCode, type CinemaPublicDetail, type CinemaPublicRoom } from '@/api/generated/model';
import { Container, headerOffset } from '@/components/layout/container';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCinemaAddress } from '@/features/public/cinemas.query';
import { ScreeningSelector } from '@/features/showtimes/screening-selector/screening-selector';
import { cn } from '@/lib/cn';

const MAX_SLUG_LENGTH = 200;

function summarizeRoomCapabilities(rooms: readonly CinemaPublicRoom[]) {
  const experiences = new Set<string>();
  let supports3D = false;

  for (const room of rooms) {
    if (room.supports3D) supports3D = true;
    for (const experience of room.experiences) {
      experiences.add(experience);
    }
  }

  return {
    experiences: Array.from(experiences),
    supports3D,
  };
}

function CinemaDetailSkeleton() {
  const { t } = useTranslation('public');

  return (
    <Container className={cn(headerOffset, 'pb-12 lg:pb-16')}>
      <div
        role="status"
        aria-busy="true"
        aria-label={t('Loading cinema details')}
        className="space-y-8"
      >
        <Skeleton className="h-4 w-32" />

        <div className="space-y-6 rounded-2xl border border-border bg-panel p-5 sm:p-6 lg:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Skeleton className="h-9 w-64 max-w-full" />
                <Skeleton className="h-6 w-24 rounded-md" />
              </div>
              <Skeleton className="h-4 w-48" />
            </div>
            <Skeleton className="h-10 w-36 rounded-lg" />
          </div>

          <div className="grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>

          <div className="space-y-3 border-t border-border pt-5">
            <Skeleton className="h-5 w-36" />
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Skeleton className="h-20 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
              <Skeleton className="h-20 w-full rounded-xl" />
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-36 w-full rounded-xl" />
        </div>
      </div>
    </Container>
  );
}

function CinemaRoomCard({ room }: { room: CinemaPublicRoom }) {
  return (
    <li className="rounded-xl border border-border bg-surface p-3.5">
      <div className="flex items-center gap-2">
        <DoorOpenIcon className="size-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
        <p className="min-w-0 text-sm font-semibold break-words text-foreground">{room.name}</p>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <span className="inline-flex items-center rounded-md border border-border bg-surface-2 px-2 py-0.5 text-xs font-medium text-soft-foreground">
          {room.supports3D ? '2D / 3D' : '2D'}
        </span>
        {room.experiences.map((experience) => (
          <span
            key={experience}
            className="inline-flex items-center rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary"
          >
            {experience}
          </span>
        ))}
      </div>
    </li>
  );
}

function CinemaInfoCard({
  cinema,
  onBrowseShowtimes,
}: {
  cinema: CinemaPublicDetail;
  onBrowseShowtimes: () => void;
}) {
  const { t } = useTranslation(['public', 'common']);
  const address = formatCinemaAddress(cinema);
  const phone = cinema.phone?.trim() ?? '';
  const capabilities = summarizeRoomCapabilities(cinema.rooms);

  return (
    <section
      aria-labelledby="cinema-heading"
      className="rounded-2xl border border-border bg-panel p-5 sm:p-6 lg:p-8"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1
              id="cinema-heading"
              className="text-2xl font-extrabold tracking-tight break-words text-foreground sm:text-3xl lg:text-4xl"
            >
              {cinema.name}
            </h1>
            {cinema.province && (
              <span className="shrink-0 rounded-md border border-border bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-soft-foreground">
                {cinema.province}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{t('{{count}} auditorium', { count: cinema.rooms.length })}</span>
            {capabilities.supports3D && (
              <>
                <span aria-hidden="true">·</span>
                <span>{t('3D capable')}</span>
              </>
            )}
            {capabilities.experiences.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{capabilities.experiences.join(', ')}</span>
              </>
            )}
          </div>
        </div>

        <Button type="button" size="sm" onClick={onBrowseShowtimes}>
          <TicketIcon className="size-4" aria-hidden="true" />
          {t('Browse showtimes')}
        </Button>
      </div>

      <dl className="mt-5 grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-subtle-foreground">
            <MapPinIcon className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <dt className="text-xs font-semibold text-muted-foreground">{t('Address')}</dt>
            <dd className="text-sm leading-relaxed break-words text-foreground">
              {address || t('Address not provided')}
            </dd>
          </div>
        </div>

        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-subtle-foreground">
            <PhoneIcon className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <dt className="text-xs font-semibold text-muted-foreground">{t('Contact')}</dt>
            <dd className="text-sm leading-relaxed break-words text-foreground">
              {phone ? (
                <a
                  href={`tel:${phone.replace(/\s+/g, '')}`}
                  className="font-medium tabular-nums text-foreground transition-colors hover:text-primary hover:underline"
                >
                  {phone}
                </a>
              ) : (
                <span className="text-muted-foreground">{t('Not provided')}</span>
              )}
            </dd>
          </div>
        </div>
      </dl>

      <div className="mt-6 border-t border-border pt-5">
        <h2 className="text-sm font-semibold text-foreground">
          {t('Public auditoriums ({{count}})', { count: cinema.rooms.length })}
        </h2>
        {cinema.rooms.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t('No public auditorium details are listed for this cinema yet.')}
          </p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cinema.rooms.map((room) => (
              <CinemaRoomCard key={room.id} room={room} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function CinemaDetailPage() {
  const { t } = useTranslation(['public', 'common']);
  const { slug = '' } = useParams();
  const trimmedSlug = slug.trim();
  const validSlug = trimmedSlug.length > 0 && trimmedSlug.length <= MAX_SLUG_LENGTH;
  const showtimesHeadingRef = useRef<HTMLHeadingElement>(null);

  const cinemaQuery = useGetCatalogCinema(validSlug ? encodeURIComponent(trimmedSlug) : '', {
    query: {
      enabled: validSlug,
    },
  });

  if (validSlug && cinemaQuery.isPending) {
    return <CinemaDetailSkeleton />;
  }

  const isNotFound =
    !validSlug ||
    (cinemaQuery.isError &&
      cinemaQuery.error instanceof ApiError &&
      (cinemaQuery.error.status === 404 || cinemaQuery.error.code === ErrorCode.CINEMANOT_FOUND));

  if (isNotFound) {
    return (
      <Container className={cn(headerOffset, 'flex flex-col items-center gap-4 py-24 text-center')}>
        <div className="flex size-12 items-center justify-center rounded-xl bg-surface-2 text-muted-foreground">
          <Building2Icon className="size-6" aria-hidden="true" />
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-foreground">
          {t('Cinema not found')}
        </h1>
        <p className="max-w-md text-sm text-muted-foreground">
          {t('This cinema is not available or could not be found.')}
        </p>
        <Button asChild variant="secondary">
          <Link to="/cinemas">{t('Back to cinemas')}</Link>
        </Button>
      </Container>
    );
  }

  if (cinemaQuery.isError || !cinemaQuery.data?.data) {
    return (
      <Container className={cn(headerOffset, 'pb-12 lg:pb-16')}>
        <div className="space-y-6">
          <Link
            to="/cinemas"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to cinemas')}
          </Link>

          <section
            aria-label={t('Cinema details error')}
            className="space-y-4 rounded-2xl border border-border bg-panel p-6 sm:p-8"
          >
            <Alert variant="error">
              <OctagonXIcon aria-hidden="true" />
              <AlertDescription className="text-error">
                {getErrorMessage(cinemaQuery.error)}
              </AlertDescription>
            </Alert>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={cinemaQuery.isFetching}
              aria-busy={cinemaQuery.isFetching || undefined}
              onClick={() => void cinemaQuery.refetch()}
            >
              {cinemaQuery.isFetching ? (
                <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCwIcon className="size-4" aria-hidden="true" />
              )}
              {t('Try again')}
            </Button>
          </section>
        </div>
      </Container>
    );
  }

  const cinema = cinemaQuery.data.data;

  const scrollToShowtimes = () => {
    showtimesHeadingRef.current?.focus();
    showtimesHeadingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <Container className={cn(headerOffset, 'pb-12 lg:pb-16')}>
      <div className="space-y-8">
        <div>
          <Link
            to="/cinemas"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            {t('Back to cinemas')}
          </Link>
        </div>

        <CinemaInfoCard cinema={cinema} onBrowseShowtimes={scrollToShowtimes} />

        <section id="showtimes" aria-labelledby="showtimes-heading" className="flex flex-col gap-5">
          <div className="space-y-1">
            <h2
              id="showtimes-heading"
              ref={showtimesHeadingRef}
              tabIndex={-1}
              className="scroll-mt-28 text-xl font-extrabold tracking-tight text-foreground outline-none sm:text-2xl lg:scroll-mt-32"
            >
              {t('Showtimes')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('Select a date and screening time at {{cinema}} to choose your seats.', {
                cinema: cinema.name,
              })}
            </p>
          </div>

          <ScreeningSelector key={cinema.id} cinemaId={cinema.id} />
        </section>
      </div>
    </Container>
  );
}
