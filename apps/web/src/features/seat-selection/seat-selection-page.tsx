import { serverTime } from '@/lib/server-time';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { z } from 'zod';
import { ArrowLeft, X } from 'lucide-react';
import {
  useGetCatalogShowtime,
  useGetCatalogShowtimeSeats,
  useGetPublicShowtimePrices,
} from '@/api/generated/endpoints/showtimes/showtimes';
import { useGetOrderCheckout } from '@/api/generated/endpoints/orders/orders';
import { useOrderCreationClosed } from '@/features/showtimes/use-order-creation-closed';
import { orderEditable } from '@/features/checkout/checkout.state';
import { ApiError } from '@/api/client';
import { getErrorMessage } from '@/api/errors';
import { Container, headerOffset } from '@/components/layout/container';
import { AgeBadge, isAgeRating } from '@/components/movie';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import { BOOKING_ACTIONS } from '@/features/booking/booking.state';
import { seatTypeLabel } from '@/features/booking/seat-type-label';
import { removedSeatsMessage, type UnavailableSeats } from '@/features/booking/unavailable-seats';
import { useBooking } from '@/features/booking/use-booking';
import { seatTypeClasses } from '@/features/room-layouts/layout-grid';
import { formatCurrency, formatDate, formatScreeningVersion, formatTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import { SeatMap } from './seat-map';
import {
  MAX_ORDER_SEATS,
  buildPriceMap,
  effectiveSelection,
  estimateTotal,
  isSelectable,
  orphanViolations,
  seatStateClasses,
} from './seat-map.rules';

const EMPTY_SET = new Set<string>();
const NO_LOST_SEATS: UnavailableSeats = { codes: [], unnamed: 0 };

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

function isGoneOrForbidden(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 403);
}

function LegendSwatch({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span
        aria-hidden="true"
        className={cn('inline-block size-3.5 rounded-sm border', className)}
      />
      {label}
    </span>
  );
}

export function SeatSelectionPage() {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const orderId = searchParams.get('orderId');
  // Remount when navigating between showtimes (or edit targets) so selection
  // and UI state never leak across pages.
  return <SeatSelectionContent key={`${id}:${orderId ?? ''}`} id={id} orderId={orderId} />;
}

function SeatSelectionContent({ id, orderId }: { id: string; orderId: string | null }) {
  const { t } = useTranslation('booking');
  const editMode = Boolean(orderId);
  const navigate = useNavigate();
  const { status: sessionStatus } = useSession();

  const showtimeQuery = useGetCatalogShowtime(id, {
    query: { enabled: Boolean(id), retry: false },
  });
  const showtime = showtimeQuery.data?.data;
  const creationClosed = useOrderCreationClosed(showtimeQuery);
  const newOrderClosed = !editMode && creationClosed;

  const orderIdValid = orderId === null || z.uuid().safeParse(orderId).success;
  const orderQuery = useGetOrderCheckout(orderId ?? '', {
    query: {
      enabled: editMode && orderIdValid && sessionStatus !== 'loading' && Boolean(id),
      retry: false,
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });
  const order = orderQuery.data?.data;
  const editable = editMode && orderEditable(order, id, serverTime(orderQuery));
  const ownSeatIds = useMemo(() => {
    if (!editable || !order) return EMPTY_SET;
    return new Set(order.items.filter((i) => i.kind === 'seat').map((i) => i.seatId));
  }, [editable, order]);

  const pricesQuery = useGetPublicShowtimePrices(id, {
    query: { enabled: Boolean(id) && showtimeQuery.isSuccess, retry: false },
  });
  const prices = useMemo(() => buildPriceMap(pricesQuery.data?.data.prices), [pricesQuery.data]);
  const pricesFailed = pricesQuery.isError;

  const seatsQuery = useGetCatalogShowtimeSeats(id, {
    query: {
      enabled: Boolean(id) && showtimeQuery.isSuccess,
      retry: false,
      staleTime: 0,
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
      refetchInterval: (query) => {
        const data = query.state.data?.data;
        if (!data || !showtime?.isOnSale || newOrderClosed || pricesFailed) return false;
        if (editMode && !editable) return false;
        return 15_000;
      },
    },
  });
  const seats = seatsQuery.data?.data;

  const readOnly =
    !showtime?.isOnSale ||
    newOrderClosed ||
    pricesFailed ||
    seatsQuery.isError ||
    (editMode && !editable);

  const flow = editMode ? { orderId: orderId ?? undefined, version: order?.version } : {};
  const { state: booking, dispatch } = useBooking(flow);
  // Kept local until the customer acts, so opening this page never drops a key that can
  // still recover a lost response.
  const [lostSeatIds, setLostSeatIds] = useState<ReadonlySet<string>>(EMPTY_SET);
  const selection = useMemo(() => {
    if (editMode && !editable) return EMPTY_SET;
    const chosen = booking.seatIds ?? [...ownSeatIds];
    return new Set(chosen.filter((sid) => !lostSeatIds.has(sid)));
  }, [editMode, editable, booking.seatIds, ownSeatIds, lostSeatIds]);

  const [maxHint, setMaxHint] = useState(false);
  const [lostNotice, setLostNotice] = useState<UnavailableSeats>(NO_LOST_SEATS);
  const now = serverTime(showtimeQuery);

  const effective = useMemo(
    () => effectiveSelection(selection, seats?.seats ?? [], prices, ownSeatIds),
    [selection, seats, prices, ownSeatIds],
  );

  const inventoryReady =
    seatsQuery.isSuccess && pricesQuery.isSuccess && (!editMode || orderQuery.isSuccess);

  // Once the full inventory is known, drop seats that became unselectable and
  // report their codes. A seat freed again later is NOT auto-reselected.
  // Render-time adjustment: after the update `lost` is empty, so it cannot loop.
  if (inventoryReady) {
    const lost = [...selection].filter((sid) => !effective.has(sid));
    if (lost.length > 0) {
      const byId = new Map((seats?.seats ?? []).map((s) => [s.id, s]));
      const known = lost.map((sid) => byId.get(sid)?.seatCode).filter(Boolean) as string[];
      setLostSeatIds((prev) => new Set([...prev, ...lost]));
      setLostNotice((prev) => ({
        codes: [...prev.codes, ...known],
        unnamed: prev.unnamed + lost.length - known.length,
      }));
    }
  }

  const violations = useMemo(
    () => orphanViolations(seats?.seats ?? [], prices, effective, ownSeatIds),
    [seats, prices, effective, ownSeatIds],
  );
  const orphanCodes = useMemo(() => {
    const byId = new Map((seats?.seats ?? []).map((s) => [s.id, s]));
    return [...violations].map((sid) => byId.get(sid)?.seatCode ?? sid);
  }, [violations, seats]);

  const changeSeats = (next: ReadonlySet<string>) => {
    dispatch({ type: BOOKING_ACTIONS.seatsChanged, seatIds: [...next] });
    setLostSeatIds(EMPTY_SET);
  };

  const toggle = (seatId: string) => {
    const seat = seats?.seats.find((s) => s.id === seatId);
    if (!seat || !isSelectable(seat, prices, ownSeatIds, readOnly)) return;
    const next = new Set(effective);
    if (next.has(seatId)) {
      next.delete(seatId);
      setMaxHint(false);
      changeSeats(next);
      return;
    }
    if (next.size >= MAX_ORDER_SEATS) {
      setMaxHint(true);
      return;
    }
    next.add(seatId);
    setMaxHint(false);
    changeSeats(next);
  };

  const total = estimateTotal(effective, seats?.seats ?? [], prices);
  const canContinue = !readOnly && effective.size > 0 && violations.size === 0;

  const onContinue = () => {
    if (!canContinue) return;
    dispatch({ type: BOOKING_ACTIONS.flowEntered, ...flow });
    // Untouched seats of an edited order stay unset so they keep following that order.
    const chosen = booking.seatIds !== null || lostSeatIds.size > 0;
    if (chosen) changeSeats(effective);
    navigate(`/showtimes/${id}/concessions`, {
      state: { ...flow, seatIds: chosen ? [...effective] : undefined },
    });
  };

  // ---- loading / error states ------------------------------------------
  if (showtimeQuery.isPending) {
    return (
      <div className={headerOffset}>
        <Container className="space-y-6 py-8">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-64 w-full max-w-2xl" />
        </Container>
      </div>
    );
  }

  if (showtimeQuery.isError) {
    return (
      <div className={headerOffset}>
        <Container className="space-y-4 py-8">
          {isNotFound(showtimeQuery.error) ? (
            <>
              <h1 className="font-display text-2xl">{t('This showtime is not available')}</h1>
              <p className="text-sm text-muted-foreground">
                {t('It may have ended or is no longer on sale.')}
              </p>
              <Button asChild variant="secondary">
                <Link to="/showtimes">{t('Browse showtimes')}</Link>
              </Button>
            </>
          ) : (
            <>
              <Alert variant="error">
                <AlertDescription>{getErrorMessage(showtimeQuery.error)}</AlertDescription>
              </Alert>
              <Button variant="secondary" onClick={() => showtimeQuery.refetch()}>
                {t('Try again')}
              </Button>
            </>
          )}
        </Container>
      </div>
    );
  }

  const movie = showtime!.movie;
  const summary = (
    <aside className="rounded-2xl border border-border bg-panel p-5">
      <h2 className="mb-3 font-medium">{t('Your selection')}</h2>
      {effective.size === 0 ? (
        <p className="text-sm text-muted-foreground">{t('Select seats on the map to continue.')}</p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {[...effective]
              .map((sid) => seats!.seats.find((s) => s.id === sid)?.seatCode ?? '')
              .sort()
              .map((code) => (
                <span
                  key={code}
                  className="rounded-md border border-seat-selected bg-seat-selected px-2 py-0.5 text-xs font-medium text-seat-selected-foreground"
                >
                  {code}
                </span>
              ))}
          </div>
          <ul className="space-y-1 text-sm">
            {[
              ...new Set(
                [...effective].map((sid) => seats!.seats.find((s) => s.id === sid)!.seatTypeCode),
              ),
            ].map((code) => {
              const count = [...effective].filter(
                (sid) => seats!.seats.find((s) => s.id === sid)!.seatTypeCode === code,
              ).length;
              const amount = (prices.get(code) ?? 0) * count;
              return (
                <li key={code} className="flex justify-between gap-4">
                  <span>
                    {seatTypeLabel(code)} × {count}
                  </span>
                  <span>{formatCurrency(amount)}</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex justify-between border-t border-border pt-3 font-medium">
            <span>{t('Estimated total')}</span>
            <span>{formatCurrency(total)}</span>
          </div>
          <p className="mt-2 text-xs text-subtle-foreground">
            {t('Estimated total. The final amount is confirmed when you continue to checkout.')}
          </p>
        </>
      )}
      <p className="mt-3 text-xs text-subtle-foreground">
        {t('You can select up to {{max}} seats per order.', { max: MAX_ORDER_SEATS })}
      </p>
      <Button className="mt-4 w-full" disabled={!canContinue} onClick={onContinue}>
        {t('Continue')}
      </Button>
    </aside>
  );

  return (
    <div className={headerOffset}>
      <Container className="space-y-6 py-6 pb-24 md:pb-6">
        <div>
          <Link
            to={`/movies/${movie.slug}`}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> {t('Back to movie')}
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl">{movie.title}</h1>
            {isAgeRating(movie.ageRating) ? <AgeBadge rating={movie.ageRating} /> : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {showtime!.cinema.name}, {showtime!.room.name}, {formatDate(showtime!.startAt)}{' '}
            {formatTime(showtime!.startAt)}, {formatScreeningVersion(showtime!.version)}
          </p>
        </div>

        {editMode && !orderIdValid && (
          <Alert>
            <AlertDescription>
              {t('This edit link is invalid.')}{' '}
              <Link to="/showtimes" className="font-medium underline">
                {t('Browse showtimes')}
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {(lostNotice.codes.length > 0 || lostNotice.unnamed > 0) && (
          <Alert variant="error">
            <AlertDescription className="flex items-center justify-between gap-3">
              <span>{removedSeatsMessage(t, lostNotice)}</span>
              <button
                type="button"
                aria-label={t('Dismiss')}
                className="shrink-0 rounded p-1 hover:bg-white/10"
                onClick={() => setLostNotice(NO_LOST_SEATS)}
              >
                <X className="size-4" />
              </button>
            </AlertDescription>
          </Alert>
        )}

        {editMode && orderQuery.isSuccess && !editable && (
          <Alert>
            <AlertDescription>
              {t('This order can no longer be changed.')}{' '}
              <Link
                to={`/checkout/${encodeURIComponent(orderId ?? '')}`}
                className="font-medium underline"
              >
                {t('Go to checkout')}
              </Link>
            </AlertDescription>
          </Alert>
        )}
        {editMode && orderQuery.isError && isGoneOrForbidden(orderQuery.error) && (
          <Alert>
            <AlertDescription>
              {t('This order can no longer be changed.')}{' '}
              <Link
                to={`/checkout/${encodeURIComponent(orderId ?? '')}`}
                className="font-medium underline"
              >
                {t('Go to checkout')}
              </Link>
            </AlertDescription>
          </Alert>
        )}
        {editMode && orderQuery.isError && !isGoneOrForbidden(orderQuery.error) && (
          <Alert variant="error">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <span>{getErrorMessage(orderQuery.error)}</span>
              <Button
                size="sm"
                variant="secondary"
                disabled={orderQuery.isFetching}
                onClick={() => void orderQuery.refetch()}
              >
                {t('Try again')}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {newOrderClosed && showtime!.isOnSale && (
          <Alert>
            <AlertDescription>{t('Online booking has closed for this showtime.')}</AlertDescription>
          </Alert>
        )}
        {!showtime!.isOnSale && (
          <Alert>
            <AlertDescription>
              {showtime!.salesOpenAt && Date.parse(showtime!.salesOpenAt) > now
                ? t('Ticket sales open at {{time}}.', {
                    time: `${formatDate(showtime!.salesOpenAt)} ${formatTime(showtime!.salesOpenAt)}`,
                  })
                : t('Ticket sales are closed for this showtime.')}
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="min-w-0">
            {seatsQuery.isPending ||
            pricesQuery.isPending ||
            (editMode && orderIdValid && orderQuery.isPending) ? (
              <Skeleton className="h-64 w-full" />
            ) : seatsQuery.isError && !seats ? (
              <div className="space-y-3">
                {isNotFound(seatsQuery.error) ? (
                  <Alert>
                    <AlertDescription>
                      {t('This showtime is not available.')}{' '}
                      <Link to="/showtimes" className="font-medium underline">
                        {t('Browse showtimes')}
                      </Link>
                    </AlertDescription>
                  </Alert>
                ) : (
                  <>
                    <Alert variant="error">
                      <AlertDescription>{getErrorMessage(seatsQuery.error)}</AlertDescription>
                    </Alert>
                    <Button variant="secondary" onClick={() => seatsQuery.refetch()}>
                      {t('Try again')}
                    </Button>
                  </>
                )}
              </div>
            ) : (
              <>
                {seatsQuery.isError &&
                  (isNotFound(seatsQuery.error) ? (
                    <Alert className="mb-4">
                      <AlertDescription>
                        {t('This showtime is not available.')}{' '}
                        <Link to="/showtimes" className="font-medium underline">
                          {t('Browse showtimes')}
                        </Link>
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <Alert variant="error" className="mb-4">
                      <AlertDescription className="flex items-center justify-between gap-3">
                        <span>{getErrorMessage(seatsQuery.error)}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={seatsQuery.isFetching}
                          onClick={() => void seatsQuery.refetch()}
                        >
                          {t('Try again')}
                        </Button>
                      </AlertDescription>
                    </Alert>
                  ))}

                {pricesFailed && (
                  <Alert variant="error" className="mb-4">
                    <AlertDescription className="flex items-center justify-between gap-3">
                      <span>
                        {pricesQuery.error instanceof ApiError && pricesQuery.error.status === 422
                          ? t(
                              'Ticket prices are not available for this showtime, so seats cannot be selected.',
                            )
                          : getErrorMessage(pricesQuery.error)}
                      </span>
                      <Button size="sm" variant="secondary" onClick={() => pricesQuery.refetch()}>
                        {t('Try again')}
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}

                {maxHint && (
                  <Alert className="mb-4">
                    <AlertDescription>
                      {t('You can select up to {{max}} seats per order.', { max: MAX_ORDER_SEATS })}
                    </AlertDescription>
                  </Alert>
                )}

                {orphanCodes.length > 0 && (
                  <Alert variant="warning" className="mb-4">
                    <AlertDescription>
                      {orphanCodes.length === 1
                        ? t(
                            'Seat {{seat}} would be left empty on its own. Choose another seat or include {{seat}}.',
                            { seat: orphanCodes[0] },
                          )
                        : t(
                            'Seats {{seats}} would be left empty on their own. Choose other seats or include them.',
                            { seats: orphanCodes.join(', ') },
                          )}
                    </AlertDescription>
                  </Alert>
                )}

                <SeatMap
                  gridRows={seats!.gridRows}
                  gridCols={seats!.gridCols}
                  seats={seats!.seats}
                  prices={prices}
                  selectedIds={effective}
                  ownSeatIds={ownSeatIds}
                  readOnly={readOnly}
                  onToggle={toggle}
                />

                <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                  {[...new Set(seats!.seats.map((s) => s.seatTypeCode))].map((code) => (
                    <LegendSwatch
                      key={code}
                      className={seatTypeClasses(code)}
                      label={
                        prices.has(code)
                          ? `${seatTypeLabel(code)}, ${formatCurrency(prices.get(code)!)}`
                          : t('{{type}}, not for sale', { type: seatTypeLabel(code) })
                      }
                    />
                  ))}
                  <LegendSwatch
                    className={seatStateClasses('selected', '')}
                    label={t('Selected')}
                  />
                  {editMode && editable && (
                    <LegendSwatch className={seatStateClasses('own', '')} label={t('Your seat')} />
                  )}
                  <LegendSwatch className={seatStateClasses('held', '')} label={t('Held')} />
                  <LegendSwatch className={seatStateClasses('sold', '')} label={t('Sold')} />
                  <LegendSwatch
                    className={seatStateClasses('unavailable', '')}
                    label={t('Unavailable')}
                  />
                  <span className="text-xs text-muted-foreground">
                    {t('Available {{available}} / {{total}}', {
                      available: seats!.seats.filter(
                        (s) => s.availability === 'available' && prices.has(s.seatTypeCode),
                      ).length,
                      total: seats!.seats.length,
                    })}
                  </span>
                </div>
              </>
            )}
          </section>
          {summary}
        </div>
      </Container>

      {/* Sticky summary bar on small screens */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-panel/95 p-3 backdrop-blur md:hidden">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">
              {t('{{count}} seat', { count: effective.size })}, {formatCurrency(total)}
            </p>
            <p className="truncate text-xs text-subtle-foreground">
              {effective.size === 0
                ? t('Up to {{max}} seats per order', { max: MAX_ORDER_SEATS })
                : t('Estimated total')}
            </p>
          </div>
          <Button disabled={!canContinue} onClick={onContinue}>
            {t('Continue')}
          </Button>
        </div>
      </div>
    </div>
  );
}
