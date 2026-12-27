import { serverTime } from '@/lib/server-time';
import type { TFunction } from 'i18next';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, Clock, Film, MapPin, X } from 'lucide-react';
import { z } from 'zod';
import {
  createOrderSchema,
  countPortions,
  editOrderSchema,
  MAX_ORDER_PORTIONS,
  MAX_ORDER_TOTAL_VND,
} from '@repo/contracts';
import {
  createOrder,
  editPendingOrder,
  getGetOrderCheckoutQueryKey,
  startGuestSession,
  useGetOrderCheckout,
} from '@/api/generated/endpoints/orders/orders';
import {
  getListCatalogCinemaConcessionsQueryKey,
  listCatalogCinemaConcessions,
} from '@/api/generated/endpoints/concessions/concessions';
import {
  getGetCatalogShowtimeSeatsQueryKey,
  useGetCatalogShowtime,
  useGetCatalogShowtimeSeats,
  useGetPublicShowtimePrices,
} from '@/api/generated/endpoints/showtimes/showtimes';
import { useOrderCreationClosed } from '@/features/showtimes/use-order-creation-closed';
import { orderEditable } from '@/features/checkout/checkout.state';
import { ApiError } from '@/api/client';
import { ErrorCode } from '@/api/generated/model';
import { getErrorMessage, toFieldErrors } from '@/api/errors';
import { wizardErrorMessage } from './order-wizard.errors';
import { Container, headerOffset } from '@/components/layout/container';
import { AgeBadge, isAgeRating, MoviePoster } from '@/components/movie';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/features/auth/session';
import {
  buildPriceMap,
  effectiveSelection,
  estimateTotal,
} from '@/features/seat-selection/seat-map.rules';
import { clearBookingDraft } from '@/features/booking/booking.draft';
import {
  BOOKING_ACTIONS,
  type BookingContact,
  type BookingFlow,
  type BookingState,
} from '@/features/booking/booking.state';
import { seatTypeLabel } from '@/features/booking/seat-type-label';
import {
  removedSeatsMessage,
  unavailableSeatsMessage,
  type UnavailableSeats,
} from '@/features/booking/unavailable-seats';
import { useBooking, useBookingContext } from '@/features/booking/use-booking';
import { tKey } from '@/i18n';
import { formatCurrency, formatDate, formatScreeningVersion, formatTime } from '@/lib/format';
import { ContactForm, type ContactErrors } from './contact-form';
import { ConcessionPicker } from './concession-picker';
import {
  buildCreatePayload,
  errorResourceIds,
  isOrderError,
  payloadHash,
  resolveIdempotencyKey,
} from './order-wizard.submit';

const EMPTY_SET = new Set<string>();
const EMPTY_CONTACT: BookingContact = { name: '', email: '' };

/** Rejections after which the sent idempotency key must not be reused. */
const KEY_REJECTED_CODES: ErrorCode[] = [
  ErrorCode.ORDERSEAT_UNAVAILABLE,
  ErrorCode.ORDERALREADY_OPEN,
  ErrorCode.ORDERIDEMPOTENCY_CONFLICT,
];

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

type ActionError = {
  /** Built while rendering, so the text follows the language on screen. */
  message: (t: TFunction<'booking'>) => string;
  checkoutOrderId?: string;
  changeSeats?: boolean;
};

const INVALID_CONTACT = {
  name: tKey('Enter your full name', 'booking'),
  email: tKey('Enter a valid email address', 'booking'),
} as const;

type PageInput = BookingFlow & { seatIds?: string[] };

/**
 * The URL carries no order id, so the flow comes from router state first (it also tells
 * back/forward entries of different flows apart), then from the booking restored on reload.
 */
function readInput(booking: BookingState, state: unknown): PageInput | null {
  const st = state as { seatIds?: unknown; orderId?: unknown; version?: unknown } | null;
  const orderId = z.uuid().safeParse(st?.orderId).data;
  const seatIds = Array.isArray(st?.seatIds)
    ? st.seatIds.filter((s): s is string => typeof s === 'string')
    : [];
  const sameFlow = booking.orderId === orderId;
  if (orderId || seatIds.length > 0 || (sameFlow && booking.seatIds !== null)) {
    const version = typeof st?.version === 'number' ? st.version : undefined;
    return { orderId, version, seatIds: seatIds.length > 0 ? seatIds : undefined };
  }
  if (booking.orderId) return { orderId: booking.orderId, version: booking.version };
  return null;
}

function isOrderGone(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 403);
}

/** Maps zod issues to contact field errors; returns whether any were found. */
function contactFieldErrors(e: unknown): ContactErrors {
  const issues = (e as { issues?: { path: (string | number)[]; code: string }[] }).issues ?? [];
  const fe: ContactErrors = {};
  for (const issue of issues) {
    const tooLong = issue.code === 'too_big';
    if (issue.path[0] === 'contact' && issue.path[1] === 'name')
      fe.name ??= tooLong ? tKey('Full name is too long', 'booking') : INVALID_CONTACT.name;
    if (issue.path[0] === 'contact' && issue.path[1] === 'email')
      fe.email ??= tooLong ? tKey('Email is too long', 'booking') : INVALID_CONTACT.email;
  }
  return fe;
}

export function OrderWizardPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const { state: booking } = useBookingContext();
  const input = readInput(booking, location.state);
  const orderId = input?.orderId;
  // Remount per showtime/edit target so state never leaks across orders.
  return <OrderWizardContent key={`${id}:${orderId ?? ''}`} id={id} input={input} />;
}

function OrderWizardContent({ id, input }: { id: string; input: PageInput | null }) {
  const { t } = useTranslation('booking');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { status: sessionStatus, user } = useSession();
  const isStaffAccount =
    sessionStatus === 'authenticated' && user !== null && user.role !== 'customer';
  const editMode = Boolean(input?.orderId);
  const { state: booking, dispatch } = useBooking({
    orderId: input?.orderId,
    version: input?.version,
  });

  const showtimeQuery = useGetCatalogShowtime(id, {
    query: { enabled: Boolean(id), retry: false },
  });
  const showtime = showtimeQuery.data?.data;
  const creationClosed = useOrderCreationClosed(showtimeQuery);
  const [rejectedAsClosed, setRejectedAsClosed] = useState(false);
  const newOrderClosed = !editMode && (creationClosed || rejectedAsClosed);

  const orderQuery = useGetOrderCheckout(input?.orderId ?? '', {
    query: {
      enabled: editMode && sessionStatus !== 'loading' && Boolean(id),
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

  const seatsQuery = useGetCatalogShowtimeSeats(id, {
    query: {
      enabled: Boolean(id) && showtimeQuery.isSuccess,
      retry: false,
      staleTime: 0,
      refetchOnMount: 'always',
    },
  });
  const seats = seatsQuery.data?.data;

  const cinemaId = showtime?.cinema.id ?? '';
  const concessionsQuery = useQuery({
    // Starts with /catalog/ so clearLocal() keeps the shared listing cached.
    queryKey: [...getListCatalogCinemaConcessionsQueryKey(cinemaId), 'all'],
    enabled: Boolean(cinemaId),
    retry: false,
    queryFn: async ({ signal }) => {
      const first = await listCatalogCinemaConcessions(
        cinemaId,
        { page: 1, limit: 100 },
        { signal },
      );
      const items = [...first.data];
      const total = first.meta.total;
      for (let page = 2; items.length < total; page += 1) {
        const next = await listCatalogCinemaConcessions(cinemaId, { page, limit: 100 }, { signal });
        if (next.data.length === 0) break;
        items.push(...next.data);
      }
      return items;
    },
  });
  const catalog = concessionsQuery.data ?? [];

  // ---- local state -------------------------------------------------------

  const [changeContact, setChangeContact] = useState(false);
  const [unavailableIds, setUnavailableIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ContactErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const guestSessionStarted = useRef(false);
  const guestRetried = useRef(false);
  const inFlight = useRef(false);

  // Untouched parts show the edited order or the signed-in customer's profile.
  const seatIds = useMemo(
    () => booking.seatIds ?? input?.seatIds ?? [...ownSeatIds],
    [booking.seatIds, input?.seatIds, ownSeatIds],
  );
  const ownConcessions = useMemo(
    () =>
      (editable && order ? order.items : [])
        .filter((i) => i.kind === 'concession')
        .map((i) => ({ concessionId: i.concessionId, quantity: i.quantity })),
    [editable, order],
  );
  const concessions = booking.concessions ?? ownConcessions;
  const quantities = new Map(concessions.map((c) => [c.concessionId, c.quantity]));
  const contact =
    booking.contact ??
    (user?.role === 'customer' ? { name: user.fullName, email: user.email } : EMPTY_CONTACT);

  const effective = useMemo(
    () => effectiveSelection(new Set(seatIds), seats?.seats ?? [], prices, ownSeatIds),
    [seatIds, seats, prices, ownSeatIds],
  );
  const inventoryReady =
    seatsQuery.isSuccess && pricesQuery.isSuccess && (!editMode || orderQuery.isSuccess);
  const lostSeatIds = inventoryReady ? seatIds.filter((sid) => !effective.has(sid)) : [];

  const portionsUsed = countPortions(concessions);
  const seatTotal = estimateTotal(effective, seats?.seats ?? [], prices);
  const concessionTotal = concessions.reduce(
    (sum, { concessionId, quantity }) =>
      sum + (catalog.find((c) => c.id === concessionId)?.effectivePrice ?? 0) * quantity,
    0,
  );
  const total = seatTotal + concessionTotal;

  // A lost POST response can make our own seats look held after a reload.
  const previousRequest = booking.idempotency;
  const selection = { showtimeId: id, seatIds, concessions, contact };
  const retryPayload =
    !editMode && !rejectedAsClosed && previousRequest && (lostSeatIds.length > 0 || newOrderClosed)
      ? createOrderSchema.safeParse(selection)
      : null;
  const recovering =
    retryPayload?.success && previousRequest?.payloadHash === payloadHash(retryPayload.data);
  const readOnly =
    !showtime?.isOnSale ||
    isStaffAccount ||
    (editMode && (!orderQuery.isSuccess || !editable)) ||
    (newOrderClosed && !recovering);
  const overLimit = !recovering && total > MAX_ORDER_TOTAL_VND;
  const canSubmit =
    !overLimit &&
    !readOnly &&
    !submitting &&
    sessionStatus !== 'loading' &&
    !seatsQuery.isError &&
    !pricesQuery.isError &&
    seatIds.length > 0 &&
    (recovering || (effective.size > 0 && lostSeatIds.length === 0)) &&
    (!editMode || (editable && !orderQuery.isFetching));

  const seatsPath = (withOrder: boolean) =>
    `/showtimes/${id}/seats${withOrder && input?.orderId ? `?orderId=${input.orderId}` : ''}`;

  const setConcession = (concessionId: string, quantity: number) => {
    dispatch({
      type: BOOKING_ACTIONS.concessionChanged,
      concessionId,
      quantity,
      shown: ownConcessions,
    });
    setUnavailableIds((prev) => {
      if (!prev.has(concessionId)) return prev;
      const next = new Set(prev);
      next.delete(concessionId);
      return next;
    });
  };

  const tryAddConcession = (concessionId: string, quantity: number) => {
    const current = quantities.get(concessionId) ?? 0;
    if (quantity > current && portionsUsed + (quantity - current) > MAX_ORDER_PORTIONS) {
      return; // the + button is disabled at the cap; the hint below explains why
    }
    setConcession(concessionId, quantity);
  };

  const onContactChange = (value: BookingContact) => {
    dispatch({ type: BOOKING_ACTIONS.contactChanged, contact: value });
    setFieldErrors({});
  };

  // ---- submit -------------------------------------------------------------

  const unavailableSeats = (ids: string[]): UnavailableSeats => {
    const codes = ids.flatMap((id) => {
      const code = seats?.seats.find((seat) => seat.id === id)?.seatCode;
      return code ? [code] : [];
    });
    return { codes, unnamed: ids.length - codes.length };
  };

  const handleOrderError = (error: unknown, createKey?: string) => {
    if (createKey && error instanceof ApiError) {
      if (error.status === 422 || KEY_REJECTED_CODES.some((code) => code === error.code))
        dispatch({ type: BOOKING_ACTIONS.idempotencyKeyDropped, key: createKey });
      if (error.status === 422 && error.code === ErrorCode.ORDERSALES_CLOSED) {
        setRejectedAsClosed(true);
        return;
      }
    }
    if (isOrderError(error, ErrorCode.ORDERSEAT_UNAVAILABLE)) {
      const ids = errorResourceIds(error, 'seatIds');
      if (ids.length > 0)
        dispatch({ type: BOOKING_ACTIONS.seatsLost, seatIds: ids, shown: seatIds });
      seatsQuery.refetch();
      const lost = unavailableSeats(ids);
      setActionError({
        message: (t) =>
          ids.length > 0
            ? removedSeatsMessage(t, lost)
            : t('Some seats are no longer available. Check the refreshed seat map.'),
        changeSeats: true,
      });
      return;
    }
    if (isOrderError(error, ErrorCode.ORDERALREADY_OPEN)) {
      setActionError({
        message: (t) => t('You already have an open order for this showtime.'),
        checkoutOrderId: errorResourceIds(error)[0],
      });
      return;
    }
    if (isOrderError(error, ErrorCode.ORDERIDEMPOTENCY_CONFLICT)) {
      setActionError({
        message: (t) => t('This request was already handled differently. Please submit again.'),
      });
      return;
    }
    if (isOrderError(error, ErrorCode.ORDERCONCESSION_UNAVAILABLE)) {
      const ids = errorResourceIds(error, 'concessions');
      setUnavailableIds((prev) => new Set([...prev, ...ids]));
      dispatch({
        type: BOOKING_ACTIONS.concessionsLost,
        concessionIds: ids,
        shown: ownConcessions,
      });
      concessionsQuery.refetch();
      const names = ids.map((cid) => catalog.find((c) => c.id === cid)?.name);
      setActionError({
        message: (t) =>
          ids.length > 0
            ? t('{{items}} is no longer available and was removed from your selection.', {
                items: names.map((name) => name ?? t('An item')).join(', '),
                count: ids.length,
              })
            : wizardErrorMessage(error),
      });
      return;
    }
    if (isOrderError(error, ErrorCode.ORDERVERSION_CONFLICT)) {
      orderQuery.refetch();
      seatsQuery.refetch();
      setActionError({ message: (t) => t('Your order changed. Review it and confirm again.') });
      return;
    }
    if (
      isOrderError(error, ErrorCode.ORDEREXPIRED) ||
      isOrderError(error, ErrorCode.ORDERINVALID_STATUS)
    ) {
      orderQuery.refetch();
      setActionError({
        message: () => wizardErrorMessage(error),
        checkoutOrderId: input?.orderId,
      });
      return;
    }
    if (
      isOrderError(error, ErrorCode.ORDERINVALID_SEAT) ||
      isOrderError(error, ErrorCode.ORDERORPHAN_SEAT)
    ) {
      seatsQuery.refetch();
      setActionError({ message: () => wizardErrorMessage(error), changeSeats: true });
      return;
    }
    const fields = toFieldErrors(error);
    if (Object.keys(fields).length > 0) {
      setFieldErrors({
        name: (fields['contact.name'] ?? fields.name) && INVALID_CONTACT.name,
        email: (fields['contact.email'] ?? fields.email) && INVALID_CONTACT.email,
      });
    }
    setActionError({ message: () => wizardErrorMessage(error) });
  };

  const applyPayloadIssues = (e: unknown) => {
    const fe = contactFieldErrors(e);
    setFieldErrors(fe);
    setActionError({
      message: (t) =>
        Object.keys(fe).length > 0
          ? t('Check the highlighted contact fields.')
          : t('Your order details are invalid. Review them and try again.'),
    });
  };

  const submitCreate = async () => {
    let payload;
    try {
      payload = buildCreatePayload(selection);
    } catch (e) {
      applyPayloadIssues(e);
      return;
    }
    try {
      if (sessionStatus === 'unauthenticated' && !guestSessionStarted.current) {
        await startGuestSession();
        guestSessionStarted.current = true;
      }
    } catch (error) {
      setActionError({ message: () => wizardErrorMessage(error) });
      return;
    }
    const hash = payloadHash(payload);
    const stored = booking.idempotency;
    if ((newOrderClosed || lostSeatIds.length > 0) && (!recovering || stored?.payloadHash !== hash))
      return;
    const { key } = resolveIdempotencyKey(stored, hash);
    dispatch({ type: BOOKING_ACTIONS.idempotencyKeySet, key, payloadHash: hash });
    const send = () => createOrder(payload, { headers: { 'Idempotency-Key': key } });
    try {
      let receipt;
      try {
        receipt = await send();
      } catch (error) {
        if (
          isOrderError(error, ErrorCode.ORDERGUEST_SESSION_REQUIRED) &&
          sessionStatus === 'unauthenticated' &&
          !guestRetried.current
        ) {
          guestRetried.current = true;
          await startGuestSession();
          guestSessionStarted.current = true;
          receipt = await send();
        } else {
          throw error;
        }
      }
      const orderId = receipt.data.orderId;
      dispatch({ type: BOOKING_ACTIONS.idempotencyKeyDropped, key });
      // Only the stored draft: this page stays visible while the checkout chunk loads.
      clearBookingDraft(id);
      queryClient.invalidateQueries({ queryKey: getGetCatalogShowtimeSeatsQueryKey(id) });
      queryClient.invalidateQueries({ queryKey: getGetOrderCheckoutQueryKey(orderId) });
      navigate(`/checkout/${orderId}`);
    } catch (error) {
      handleOrderError(error, key);
    }
  };

  const submitEdit = async () => {
    if (!order || !input?.orderId) return;
    let body;
    try {
      body = editOrderSchema.parse({
        version: order.version,
        seatIds: [...effective].sort(),
        concessions: [...concessions].sort((a, b) => a.concessionId.localeCompare(b.concessionId)),
        ...(changeContact ? { contact } : {}),
      });
    } catch (e) {
      applyPayloadIssues(e);
      return;
    }
    try {
      const response = await editPendingOrder(input.orderId, body);
      clearBookingDraft(id);
      queryClient.setQueryData(getGetOrderCheckoutQueryKey(input.orderId), response);
      queryClient.invalidateQueries({ queryKey: getGetCatalogShowtimeSeatsQueryKey(id) });
      navigate(`/checkout/${input.orderId}`);
    } catch (error) {
      handleOrderError(error);
    }
  };

  const onSubmit = async () => {
    // ref guard: `submitting` state lags one render, so two fast clicks could
    // both enter before it flips.
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setActionError(null);
    try {
      if (editMode) await submitEdit();
      else await submitCreate();
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  // ---- loading / error states ----------------------------------------------

  if (!input) {
    return (
      <main className={headerOffset}>
        <Container className="space-y-4 py-8">
          <h1 className="font-display text-2xl">{t('Select your seats first')}</h1>
          <p className="text-sm text-muted-foreground">
            {t('Choose seats on the seat map before picking concessions.')}
          </p>
          <Button asChild variant="secondary">
            <Link to={seatsPath(false)}>{t('Select seats')}</Link>
          </Button>
        </Container>
      </main>
    );
  }

  if (showtimeQuery.isPending) {
    return (
      <main className={headerOffset}>
        <Container className="space-y-6 py-8">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-5 w-56" />
          <Skeleton className="h-40 w-full" />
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
              <h1 className="font-display text-2xl">{t('This showtime is not available')}</h1>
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
      </main>
    );
  }

  if (isStaffAccount) {
    return (
      <main className={headerOffset}>
        <Container className="space-y-4 py-8">
          <Alert>
            <AlertDescription>
              {t("Staff accounts can't book online. Sign out to book as a guest.")}
            </AlertDescription>
          </Alert>
          <Button asChild variant="secondary">
            <Link to={seatsPath(editMode)}>{t('Change seats')}</Link>
          </Button>
        </Container>
      </main>
    );
  }

  const movie = showtime!.movie;
  const effectiveCodes = [...effective]
    .map((sid) => seats?.seats.find((s) => s.id === sid)?.seatCode ?? '')
    .sort();

  const inventoryPending =
    seatsQuery.isPending || pricesQuery.isPending || (editMode && orderQuery.isPending);

  const summary = (
    <aside className="rounded-2xl border border-border bg-panel p-5">
      <h2 className="mb-3 font-medium">{t('Your order')}</h2>
      {inventoryPending ? (
        <div className="space-y-2" aria-label={t('Loading order summary')}>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ) : (
        <>
          <ul className="space-y-1 text-sm">
            {[
              ...new Set(
                [...effective].map((sid) => seats?.seats.find((s) => s.id === sid)?.seatTypeCode),
              ),
            ].map((code) => {
              const count = [...effective].filter(
                (sid) => seats?.seats.find((s) => s.id === sid)?.seatTypeCode === code,
              ).length;
              return (
                <li key={code} className="flex justify-between gap-4">
                  <span>
                    {seatTypeLabel(code ?? '')} × {count}
                  </span>
                  <span>{formatCurrency((prices.get(code ?? '') ?? 0) * count)}</span>
                </li>
              );
            })}
            {concessions.map(({ concessionId: cid, quantity: qty }) => {
              const item = catalog.find((c) => c.id === cid);
              return (
                <li key={cid} className="flex justify-between gap-4">
                  <span className="truncate">
                    {item?.name ?? t('Item')} × {qty}
                  </span>
                  <span>
                    {item && item.effectivePrice > 0
                      ? formatCurrency(item.effectivePrice * qty)
                      : t('Free')}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex justify-between border-t border-border pt-3 font-medium">
            <span>{t('Estimated total')}</span>
            <span>{formatCurrency(total)}</span>
          </div>
          <p className="mt-2 text-xs text-subtle-foreground">
            {t('Estimated. The final amount is confirmed by the server.')}
          </p>
        </>
      )}
      <Button className="mt-4 w-full" disabled={!canSubmit} onClick={onSubmit}>
        {submitting
          ? t('Submitting…')
          : editMode
            ? t('Save changes')
            : recovering
              ? t('Recover order')
              : t('Create order')}
      </Button>
    </aside>
  );

  return (
    <main className={headerOffset}>
      <Container className="space-y-6 py-6 pb-24 md:pb-6">
        <div className="space-y-3">
          <Link
            to={seatsPath(editMode)}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> {t('Change seats')}
          </Link>
          <div className="flex gap-4 rounded-xl border border-white/10 bg-surface p-4 sm:p-5">
            <MoviePoster
              src={movie.posterUrl}
              alt={t('{{title}} poster', { title: movie.title })}
              width={64}
              height={96}
              className="h-24 w-16 shrink-0 rounded-lg object-cover"
            />
            <div className="flex min-w-0 flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl">{movie.title}</h1>
                {isAgeRating(movie.ageRating) ? <AgeBadge rating={movie.ageRating} /> : null}
              </div>
              <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-x-5">
                <li className="flex items-center gap-1.5">
                  <MapPin className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  {showtime!.cinema.name}, {showtime!.room.name}
                </li>
                <li className="flex items-center gap-1.5">
                  <Calendar className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  {formatDate(showtime!.startAt)}
                </li>
                <li className="flex items-center gap-1.5">
                  <Clock className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  {formatTime(showtime!.startAt)}
                </li>
                <li className="flex items-center gap-1.5">
                  <Film className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  {formatScreeningVersion(showtime!.version)}
                </li>
              </ul>
              <div>
                <p className="text-xs font-semibold tracking-wide text-muted-foreground">
                  {t('Seats ({{total}})', { total: effectiveCodes.length })}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {effectiveCodes.map((code) => (
                    <span
                      key={code}
                      className="rounded-md border border-seat-selected bg-seat-selected px-2 py-0.5 text-xs font-medium text-seat-selected-foreground"
                    >
                      {code}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {newOrderClosed && !recovering && showtime!.isOnSale && (
          <Alert>
            <AlertDescription>{t('Online booking has closed for this showtime.')}</AlertDescription>
          </Alert>
        )}
        {!showtime!.isOnSale && (
          <Alert>
            <AlertDescription>
              {showtime!.salesOpenAt
                ? t('Ticket sales open at {{time}}.', {
                    time: `${formatDate(showtime!.salesOpenAt)} ${formatTime(showtime!.salesOpenAt)}`,
                  })
                : t('Ticket sales are closed for this showtime.')}
            </AlertDescription>
          </Alert>
        )}

        {editMode && orderQuery.isSuccess && !editable && (
          <Alert>
            <AlertDescription>
              {t('This order can no longer be changed.')}{' '}
              <Link
                to={`/checkout/${encodeURIComponent(input.orderId!)}`}
                className="font-medium underline"
              >
                {t('Go to checkout')}
              </Link>
            </AlertDescription>
          </Alert>
        )}
        {editMode && orderQuery.isError && isOrderGone(orderQuery.error) && (
          <Alert>
            <AlertDescription>
              {t('This order can no longer be changed.')}{' '}
              <Link
                to={`/checkout/${encodeURIComponent(input.orderId!)}`}
                className="font-medium underline"
              >
                {t('Go to checkout')}
              </Link>
            </AlertDescription>
          </Alert>
        )}
        {editMode && orderQuery.isError && !isOrderGone(orderQuery.error) && (
          <Alert variant="error">
            <AlertDescription className="flex items-center justify-between gap-3">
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

        {seatsQuery.isError && (
          <Alert variant="error">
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
        )}
        {pricesQuery.isError && (
          <Alert variant="error">
            <AlertDescription className="flex items-center justify-between gap-3">
              <span>
                {pricesQuery.error instanceof ApiError && pricesQuery.error.status === 422
                  ? t('Ticket prices are not available for this showtime.')
                  : getErrorMessage(pricesQuery.error)}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={pricesQuery.isFetching}
                onClick={() => void pricesQuery.refetch()}
              >
                {t('Try again')}
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {overLimit && (
          <Alert variant="error">
            <AlertDescription>
              {t('The order limit is {{amount}}. Remove seats or concessions to continue.', {
                amount: formatCurrency(MAX_ORDER_TOTAL_VND),
              })}
            </AlertDescription>
          </Alert>
        )}
        {recovering && (
          <Alert>
            <AlertDescription>
              {t(
                'Your last request may have reserved these seats. Retry the same request to recover your order.',
              )}
            </AlertDescription>
          </Alert>
        )}
        {!recovering && lostSeatIds.length > 0 && (
          <Alert variant="error">
            <AlertDescription>
              {unavailableSeatsMessage(t, unavailableSeats(lostSeatIds))}{' '}
              <Link to={seatsPath(editMode)} className="font-medium underline">
                {t('Change seats')}
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {actionError && (
          <Alert variant="error">
            <AlertDescription className="flex items-start justify-between gap-3">
              <span>
                {actionError.message(t)}{' '}
                {actionError.checkoutOrderId && (
                  <Link
                    to={`/checkout/${encodeURIComponent(actionError.checkoutOrderId)}`}
                    className="font-medium underline"
                  >
                    {t('Continue that order')}
                  </Link>
                )}
                {actionError.changeSeats && (
                  <Link to={seatsPath(editMode)} className="font-medium underline">
                    {t('Change seats')}
                  </Link>
                )}
              </span>
              <button
                type="button"
                aria-label={t('Dismiss')}
                className="shrink-0 rounded p-1 hover:bg-white/10"
                onClick={() => setActionError(null)}
              >
                <X className="size-4" />
              </button>
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-8">
            <section>
              <h2 className="mb-1 font-medium">{t('Add concessions')}</h2>
              <p className="mb-3 text-xs text-subtle-foreground">
                {t('Optional. You can skip this step.')}
              </p>
              {portionsUsed >= MAX_ORDER_PORTIONS && (
                <Alert className="mb-3">
                  <AlertDescription>
                    {t('Up to {{max}} concession items per order.', { max: MAX_ORDER_PORTIONS })}
                  </AlertDescription>
                </Alert>
              )}
              {concessionsQuery.isPending ? (
                <Skeleton className="h-32 w-full" />
              ) : concessionsQuery.isError ? (
                <div className="space-y-3">
                  <Alert variant="error">
                    <AlertDescription>{getErrorMessage(concessionsQuery.error)}</AlertDescription>
                  </Alert>
                  <Button variant="secondary" size="sm" onClick={() => concessionsQuery.refetch()}>
                    {t('Try again')}
                  </Button>
                </div>
              ) : (
                <ConcessionPicker
                  items={catalog}
                  unavailableIds={unavailableIds}
                  quantities={quantities}
                  portionsUsed={portionsUsed}
                  maxPortions={MAX_ORDER_PORTIONS}
                  readOnly={readOnly}
                  onChange={tryAddConcession}
                />
              )}
            </section>

            <section>
              <h2 className="mb-3 font-medium">{t('Contact')}</h2>
              {editMode && !changeContact ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">
                    {t('Keep current contact details')}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setChangeContact(true)}
                  >
                    {t('Change contact details')}
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {editMode && (
                    <button
                      type="button"
                      className="text-xs text-muted-foreground underline"
                      onClick={() => setChangeContact(false)}
                    >
                      {t('Keep current contact details')}
                    </button>
                  )}
                  <ContactForm
                    value={contact}
                    errors={fieldErrors}
                    disabled={readOnly}
                    onChange={onContactChange}
                  />
                </div>
              )}
            </section>
          </div>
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
            <p className="truncate text-xs text-subtle-foreground">{t('Estimated total')}</p>
          </div>
          <Button disabled={!canSubmit} onClick={onSubmit}>
            {editMode ? t('Save changes') : recovering ? t('Recover order') : t('Create order')}
          </Button>
        </div>
      </div>
    </main>
  );
}
