import { serverTime } from '@/lib/server-time';
import { useMemo, useState } from 'react';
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
import { readSeatDraft, updateSeatDraft } from './seat-selection.draft';

const EMPTY_SET = new Set<string>();

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

function isGoneOrForbidden(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 403);
}

function LegendSwatch({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className={cn('inline-block size-3.5 rounded-sm border', className)} />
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

  // selection === null until the initial source is known (own seats in edit
  // mode, restored draft otherwise). Set during render, one-time only.
  const [selection, setSelection] = useState<Set<string> | null>(null);
  if (selection === null) {
    if (editMode && !orderIdValid) {
      setSelection(new Set());
    } else if (editMode && orderQuery.isSuccess) {
      setSelection(new Set(ownSeatIds));
    } else if (editMode && orderQuery.isError && isGoneOrForbidden(orderQuery.error)) {
      setSelection(new Set());
    } else if (!editMode) {
      const draft = readSeatDraft(id);
      // Drafts carrying an orderId belong to an edit flow, ignore them here.
      setSelection(new Set(draft && !draft.orderId ? draft.seatIds : []));
    }
  }

  const [maxHint, setMaxHint] = useState(false);
  const [lostNotice, setLostNotice] = useState<string[]>([]);
  const now = serverTime(showtimeQuery);

  const effective = useMemo(
    () => effectiveSelection(selection ?? EMPTY_SET, seats?.seats ?? [], prices, ownSeatIds),
    [selection, seats, prices, ownSeatIds],
  );

  const inventoryReady =
    seatsQuery.isSuccess && pricesQuery.isSuccess && (!editMode || orderQuery.isSuccess);

  // Once the full inventory is known, drop seats that became unselectable and
  // report their codes, a seat freed again later is NOT auto-reselected.
  // Render-time adjustment: after the update `lost` is empty, so it cannot loop.
  if (inventoryReady && selection !== null) {
    const lost = [...selection].filter((sid) => !effective.has(sid));
    if (lost.length > 0) {
      const byId = new Map((seats?.seats ?? []).map((s) => [s.id, s]));
      const known = lost.map((sid) => byId.get(sid)?.seatCode).filter(Boolean) as string[];
      const unknown = lost.length - known.length;
      const parts = [...known, ...(unknown ? [`${unknown} seat${unknown === 1 ? '' : 's'}`] : [])];
      setSelection(new Set(effective));
      setLostNotice((prev) => [...prev, ...parts]);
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

  const toggle = (seatId: string) => {
    const seat = seats?.seats.find((s) => s.id === seatId);
    if (!seat || !isSelectable(seat, prices, ownSeatIds, readOnly)) return;
    const next = effectiveSelection(selection ?? EMPTY_SET, seats?.seats ?? [], prices, ownSeatIds);
    if (next.has(seatId)) {
      next.delete(seatId);
      setMaxHint(false);
      setSelection(next);
      return;
    }
    if (next.size >= MAX_ORDER_SEATS) {
      setMaxHint(true);
      return;
    }
    next.add(seatId);
    setMaxHint(false);
    setSelection(next);
  };

  const total = estimateTotal(effective, seats?.seats ?? [], prices);
  const canContinue = !readOnly && effective.size > 0 && violations.size === 0;

  const onContinue = () => {
    if (!canContinue) return;
    const seatIds = [...effective];
    const editing = editMode && editable && order ? order : null;
    // Merge so concessions/contact entered on the next step survive a "Change
    // seats" round-trip; updateSeatDraft drops the idempotency key when seats
    // change.
    updateSeatDraft(id, {
      seatIds,
      orderId: editing?.orderId ?? null,
      version: editing?.version ?? null,
    });
    navigate(`/showtimes/${id}/concessions`, {
      state: { seatIds, orderId: editing?.orderId, version: editing?.version },
    });
  };

  // ---- loading / error states ------------------------------------------
  if (showtimeQuery.isPending) {
    return (
      <main className={headerOffset}>
        <Container className="space-y-6 py-8">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-64 w-full max-w-2xl" />
        </Container>
      </main>
    );
  }

  if (showtimeQuery.isError) {
    return (
      <main className={headerOffset}>
        <Container className="space-y-4 py-8">
          {isNotFound(showtimeQuery.error) ? (
            <>
              <h1 className="font-display text-2xl">This showtime is not available</h1>
              <p className="text-sm text-muted-foreground">
                It may have ended or is no longer on sale.
              </p>
              <Button asChild variant="secondary">
                <Link to="/showtimes">Browse showtimes</Link>
              </Button>
            </>
          ) : (
            <>
              <Alert variant="error">
                <AlertDescription>{getErrorMessage(showtimeQuery.error)}</AlertDescription>
              </Alert>
              <Button variant="secondary" onClick={() => showtimeQuery.refetch()}>
                Try again
              </Button>
            </>
          )}
        </Container>
      </main>
    );
  }

  const movie = showtime!.movie;
  const summary = (
    <aside className="rounded-2xl border border-border bg-panel p-5">
      <h2 className="mb-3 font-medium">Your selection</h2>
      {effective.size === 0 ? (
        <p className="text-sm text-muted-foreground">Select seats on the map to continue.</p>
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
                    {code} × {count}
                  </span>
                  <span>{formatCurrency(amount)}</span>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex justify-between border-t border-border pt-3 font-medium">
            <span>Estimated total</span>
            <span>{formatCurrency(total)}</span>
          </div>
          <p className="mt-2 text-xs text-subtle-foreground">
            Estimated total. The final amount is confirmed when you continue to checkout.
          </p>
        </>
      )}
      <p className="mt-3 text-xs text-subtle-foreground">
        You can select up to {MAX_ORDER_SEATS} seats per order.
      </p>
      <Button className="mt-4 w-full" disabled={!canContinue} onClick={onContinue}>
        Continue
      </Button>
    </aside>
  );

  return (
    <main className={headerOffset}>
      <Container className="space-y-6 py-6 pb-24 md:pb-6">
        <div>
          <Link
            to={`/movies/${movie.slug}`}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> Back to movie
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl">{movie.title}</h1>
            {isAgeRating(movie.ageRating) ? <AgeBadge rating={movie.ageRating} /> : null}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {showtime!.cinema.name} · {showtime!.room.name} · {formatDate(showtime!.startAt)}{' '}
            {formatTime(showtime!.startAt)} · {formatScreeningVersion(showtime!.version)}
          </p>
        </div>

        {editMode && !orderIdValid && (
          <Alert>
            <AlertDescription>
              This edit link is invalid.{' '}
              <Link to="/showtimes" className="font-medium underline">
                Browse showtimes
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {lostNotice.length > 0 && (
          <Alert variant="error">
            <AlertDescription className="flex items-center justify-between gap-3">
              <span>
                {lostNotice.length === 1 && lostNotice[0] === '1 seat'
                  ? 'A seat is no longer available and was removed from your selection.'
                  : lostNotice.length === 1
                    ? `Seat ${lostNotice[0]} is no longer available and was removed from your selection.`
                    : `Seats ${lostNotice.join(', ')} are no longer available and were removed from your selection.`}
              </span>
              <button
                type="button"
                aria-label="Dismiss"
                className="shrink-0 rounded p-1 hover:bg-white/10"
                onClick={() => setLostNotice([])}
              >
                <X className="size-4" />
              </button>
            </AlertDescription>
          </Alert>
        )}

        {editMode && orderQuery.isSuccess && !editable && (
          <Alert>
            <AlertDescription>
              This order can no longer be changed.{' '}
              <Link
                to={`/checkout/${encodeURIComponent(orderId ?? '')}`}
                className="font-medium underline"
              >
                Go to checkout
              </Link>
            </AlertDescription>
          </Alert>
        )}
        {editMode && orderQuery.isError && isGoneOrForbidden(orderQuery.error) && (
          <Alert>
            <AlertDescription>
              This order can no longer be changed.{' '}
              <Link
                to={`/checkout/${encodeURIComponent(orderId ?? '')}`}
                className="font-medium underline"
              >
                Go to checkout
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
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {newOrderClosed && showtime!.isOnSale && (
          <Alert>
            <AlertDescription>Online booking has closed for this showtime.</AlertDescription>
          </Alert>
        )}
        {!showtime!.isOnSale && (
          <Alert>
            <AlertDescription>
              {showtime!.salesOpenAt && Date.parse(showtime!.salesOpenAt) > now
                ? `Ticket sales open at ${formatDate(showtime!.salesOpenAt)} ${formatTime(showtime!.salesOpenAt)}.`
                : 'Ticket sales are closed for this showtime.'}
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
                      This showtime is not available.{' '}
                      <Link to="/showtimes" className="font-medium underline">
                        Browse showtimes
                      </Link>
                    </AlertDescription>
                  </Alert>
                ) : (
                  <>
                    <Alert variant="error">
                      <AlertDescription>{getErrorMessage(seatsQuery.error)}</AlertDescription>
                    </Alert>
                    <Button variant="secondary" onClick={() => seatsQuery.refetch()}>
                      Try again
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
                        This showtime is not available.{' '}
                        <Link to="/showtimes" className="font-medium underline">
                          Browse showtimes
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
                          Try again
                        </Button>
                      </AlertDescription>
                    </Alert>
                  ))}

                {pricesFailed && (
                  <Alert variant="error" className="mb-4">
                    <AlertDescription className="flex items-center justify-between gap-3">
                      <span>
                        {pricesQuery.error instanceof ApiError && pricesQuery.error.status === 422
                          ? 'Ticket prices are not available for this showtime, so seats cannot be selected.'
                          : getErrorMessage(pricesQuery.error)}
                      </span>
                      <Button size="sm" variant="secondary" onClick={() => pricesQuery.refetch()}>
                        Try again
                      </Button>
                    </AlertDescription>
                  </Alert>
                )}

                {maxHint && (
                  <Alert className="mb-4">
                    <AlertDescription>
                      You can select up to {MAX_ORDER_SEATS} seats per order.
                    </AlertDescription>
                  </Alert>
                )}

                {orphanCodes.length > 0 && (
                  <Alert variant="warning" className="mb-4">
                    <AlertDescription>
                      {orphanCodes.length === 1
                        ? `Seat ${orphanCodes[0]} would be left empty on its own. Choose another seat or include ${orphanCodes[0]}.`
                        : `Seats ${orphanCodes.join(', ')} would be left empty on their own. Choose other seats or include them.`}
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
                          ? `${code} · ${formatCurrency(prices.get(code)!)}`
                          : `${code} · not for sale`
                      }
                    />
                  ))}
                  <LegendSwatch className={seatStateClasses('selected', '')} label="Selected" />
                  {editMode && editable && (
                    <LegendSwatch className={seatStateClasses('own', '')} label="Your seat" />
                  )}
                  <LegendSwatch className={seatStateClasses('held', '')} label="Held" />
                  <LegendSwatch className={seatStateClasses('sold', '')} label="Sold" />
                  <LegendSwatch
                    className={seatStateClasses('unavailable', '')}
                    label="Unavailable"
                  />
                  <span className="text-xs text-muted-foreground">
                    Available{' '}
                    {
                      seats!.seats.filter(
                        (s) => s.availability === 'available' && prices.has(s.seatTypeCode),
                      ).length
                    }{' '}
                    / {seats!.seats.length}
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
              {effective.size} seat{effective.size === 1 ? '' : 's'} · {formatCurrency(total)}
            </p>
            <p className="truncate text-xs text-subtle-foreground">
              {effective.size === 0
                ? `Up to ${MAX_ORDER_SEATS} seats per order`
                : 'Estimated total'}
            </p>
          </div>
          <Button disabled={!canContinue} onClick={onContinue}>
            Continue
          </Button>
        </div>
      </div>
    </main>
  );
}
