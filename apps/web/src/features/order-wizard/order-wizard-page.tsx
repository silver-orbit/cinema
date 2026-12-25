import { serverTime } from '@/lib/server-time';
import { useMemo, useRef, useState } from 'react';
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
import {
  clearSeatDraft,
  readSeatDraft,
  updateSeatDraft,
} from '@/features/seat-selection/seat-selection.draft';
import { formatCurrency, formatDate, formatScreeningVersion, formatTime } from '@/lib/format';
import { ContactForm, type ContactValue } from './contact-form';
import { ConcessionPicker } from './concession-picker';
import {
  buildCreatePayload,
  errorResourceIds,
  isOrderError,
  payloadHash,
  resolveIdempotencyKey,
  type ConcessionSelection,
} from './order-wizard.submit';

const EMPTY_SET = new Set<string>();

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

type PageInput = { seatIds: string[]; orderId?: string; version?: number };

function readInput(showtimeId: string, state: unknown): PageInput | null {
  const st = state as { seatIds?: unknown; orderId?: unknown; version?: unknown } | null;
  const stateOrderId = z.uuid().safeParse(st?.orderId).success
    ? (st!.orderId as string)
    : undefined;
  // The seat page writes the draft before navigating and the wizard keeps it
  // in sync, so a reload restores the freshest selection.
  const draft = readSeatDraft(showtimeId);
  if (draft && draft.seatIds.length > 0 && draft.orderId === stateOrderId) {
    return { seatIds: draft.seatIds, orderId: draft.orderId, version: draft.version };
  }
  if (st && Array.isArray(st.seatIds) && st.seatIds.length > 0) {
    return {
      seatIds: st.seatIds.filter((s): s is string => typeof s === 'string'),
      orderId: stateOrderId,
      version: typeof st.version === 'number' ? st.version : undefined,
    };
  }
  if (!draft || draft.seatIds.length === 0) return null;
  return { seatIds: draft.seatIds, orderId: draft.orderId, version: draft.version };
}

function isOrderGone(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 403);
}

/** Maps zod issues to contact field errors; returns whether any were found. */
function contactFieldErrors(e: unknown): { name?: string; email?: string } {
  const issues = (e as { issues?: { path: (string | number)[]; message: string }[] }).issues ?? [];
  const fe: { name?: string; email?: string } = {};
  for (const issue of issues) {
    if (issue.path[0] === 'contact' && issue.path[1] === 'name') fe.name ??= issue.message;
    if (issue.path[0] === 'contact' && issue.path[1] === 'email') fe.email ??= issue.message;
  }
  return fe;
}

export function OrderWizardPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const input = readInput(id, location.state);
  const orderId = input?.orderId;
  // Remount per showtime/edit target so state never leaks across orders.
  return <OrderWizardContent key={`${id}:${orderId ?? ''}`} id={id} input={input} />;
}

function OrderWizardContent({ id, input }: { id: string; input: PageInput | null }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { status: sessionStatus, user } = useSession();
  const isStaffAccount =
    sessionStatus === 'authenticated' && user !== null && user.role !== 'customer';
  const editMode = Boolean(input?.orderId);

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

  const [seatIds, setSeatIds] = useState<string[] | null>(input?.seatIds ?? null);
  const [quantities, setQuantities] = useState<Map<string, number> | null>(null);
  const [contact, setContact] = useState<ContactValue | null>(null);
  const [changeContact, setChangeContact] = useState(false);
  const [unavailableIds, setUnavailableIds] = useState<Set<string>>(new Set());
  const [actionError, setActionError] = useState<{
    message: string;
    seats?: string[];
    checkoutOrderId?: string;
    changeSeats?: boolean;
  } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const guestSessionStarted = useRef(false);
  const guestRetried = useRef(false);
  const inFlight = useRef(false);

  // One-time initialisation during render, like the seat page. In edit mode
  // wait for the order (or a definitive 404/403) so items can prefill.
  if (
    quantities === null &&
    (!editMode || orderQuery.isSuccess || (orderQuery.isError && isOrderGone(orderQuery.error)))
  ) {
    const draft = readSeatDraft(id);
    let initial: ConcessionSelection[] | undefined;
    if (draft?.concessions && draft.orderId === input?.orderId) {
      initial = draft.concessions;
    } else if (editable && order) {
      initial = order.items
        .filter((i) => i.kind === 'concession')
        .map((i) => ({ concessionId: i.concessionId, quantity: i.quantity }));
    }
    setQuantities(new Map((initial ?? []).map((c) => [c.concessionId, c.quantity])));
  }
  if (contact === null) {
    const draft = readSeatDraft(id);
    if (draft?.contact && draft.orderId === input?.orderId) {
      setContact(draft.contact);
    } else if (sessionStatus === 'authenticated' && user?.role === 'customer') {
      setContact({ name: user.fullName, email: user.email });
    } else if (sessionStatus !== 'loading') {
      setContact({ name: '', email: '' });
    }
  }

  const effective = useMemo(
    () => effectiveSelection(new Set(seatIds ?? []), seats?.seats ?? [], prices, ownSeatIds),
    [seatIds, seats, prices, ownSeatIds],
  );
  const inventoryReady =
    seatsQuery.isSuccess && pricesQuery.isSuccess && (!editMode || orderQuery.isSuccess);
  const lostSeatIds = inventoryReady && seatIds ? seatIds.filter((sid) => !effective.has(sid)) : [];

  const portionsUsed = countPortions(
    [...(quantities ?? new Map()).entries()].map(([, quantity]) => ({ quantity })),
  );
  const seatTotal = estimateTotal(effective, seats?.seats ?? [], prices);
  const concessionTotal = [...(quantities ?? new Map()).entries()].reduce(
    (sum, [cid, qty]) => sum + (catalog.find((c) => c.id === cid)?.effectivePrice ?? 0) * qty,
    0,
  );
  const total = seatTotal + concessionTotal;

  // A lost POST response can make our own seats look held after a reload.
  const previousRequest = readSeatDraft(id)?.idempotency;
  const selection = {
    showtimeId: id,
    seatIds: seatIds ?? [],
    concessions: Array.from(quantities ?? [], ([concessionId, quantity]) => ({
      concessionId,
      quantity,
    })),
    contact,
  };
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
    (seatIds?.length ?? 0) > 0 &&
    (recovering || (effective.size > 0 && lostSeatIds.length === 0)) &&
    contact !== null &&
    (!editMode || (editable && !orderQuery.isFetching));

  const seatsPath = (withOrder: boolean) =>
    `/showtimes/${id}/seats${withOrder && input?.orderId ? `?orderId=${input.orderId}` : ''}`;

  const setConcession = (concessionId: string, quantity: number) => {
    setQuantities((prev) => {
      const next = new Map(prev ?? []);
      if (quantity <= 0) next.delete(concessionId);
      else next.set(concessionId, quantity);
      updateSeatDraft(id, {
        concessions: [...next].map(([cid, q]) => ({ concessionId: cid, quantity: q })),
      });
      return next;
    });
    setUnavailableIds((prev) => {
      if (!prev.has(concessionId)) return prev;
      const next = new Set(prev);
      next.delete(concessionId);
      return next;
    });
  };

  const tryAddConcession = (concessionId: string, quantity: number) => {
    const current = quantities?.get(concessionId) ?? 0;
    if (quantity > current && portionsUsed + (quantity - current) > MAX_ORDER_PORTIONS) {
      return; // the + button is disabled at the cap; the hint below explains why
    }
    setConcession(concessionId, quantity);
  };

  const onContactChange = (value: ContactValue) => {
    setContact(value);
    setFieldErrors({});
    updateSeatDraft(id, { contact: value });
  };

  // ---- submit -------------------------------------------------------------

  const unavailableSeats = (ids: string[]) => {
    const codes = ids.flatMap((id) => {
      const code = seats?.seats.find((seat) => seat.id === id)?.seatCode;
      return code ? [code] : [];
    });
    const missing = ids.length - codes.length;
    const known = codes.length ? `Seat${codes.length === 1 ? '' : 's'} ${codes.join(', ')}` : '';
    const unnamed = missing ? `${missing} seat${missing === 1 ? '' : 's'}` : '';
    return `${[known, unnamed].filter(Boolean).join(' and ')} ${ids.length === 1 ? 'is' : 'are'} no longer available`;
  };

  const handleOrderError = (error: unknown, createKey?: string) => {
    if (createKey && error instanceof ApiError && error.status === 422) {
      if (readSeatDraft(id)?.idempotency?.key === createKey)
        updateSeatDraft(id, { idempotency: null });
      if (error.code === ErrorCode.ORDERSALES_CLOSED) {
        setRejectedAsClosed(true);
        return;
      }
    }
    if (isOrderError(error, ErrorCode.ORDERSEAT_UNAVAILABLE)) {
      const ids = errorResourceIds(error, 'seatIds');
      const nextSeats = (seatIds ?? []).filter((sid) => !ids.includes(sid));
      setSeatIds(nextSeats);
      updateSeatDraft(id, { seatIds: nextSeats, idempotency: null });
      seatsQuery.refetch();
      setActionError({
        message: !ids.length
          ? 'Some seats are no longer available. Check the refreshed seat map.'
          : `${unavailableSeats(ids)} and ${ids.length === 1 ? 'was' : 'were'} removed from your selection.`,
        changeSeats: true,
      });
      return;
    }
    if (isOrderError(error, ErrorCode.ORDERALREADY_OPEN)) {
      updateSeatDraft(id, { idempotency: null });
      setActionError({
        message: 'You already have an open order for this showtime.',
        checkoutOrderId: errorResourceIds(error)[0],
      });
      return;
    }
    if (isOrderError(error, ErrorCode.ORDERIDEMPOTENCY_CONFLICT)) {
      updateSeatDraft(id, { idempotency: null });
      setActionError({
        message: 'This request was already handled differently. Please submit again.',
      });
      return;
    }
    if (isOrderError(error, ErrorCode.ORDERCONCESSION_UNAVAILABLE)) {
      const ids = errorResourceIds(error, 'concessions');
      setUnavailableIds((prev) => new Set([...prev, ...ids]));
      setQuantities((prev) => {
        const next = new Map(prev ?? []);
        ids.forEach((cid) => next.delete(cid));
        updateSeatDraft(id, {
          concessions: [...next].map(([cid, q]) => ({ concessionId: cid, quantity: q })),
        });
        return next;
      });
      concessionsQuery.refetch();
      const names = ids.map((cid) => catalog.find((c) => c.id === cid)?.name ?? 'An item');
      setActionError({
        message: `${names.join(', ')} ${ids.length === 1 ? 'is' : 'are'} no longer available and ${
          ids.length === 1 ? 'was' : 'were'
        } removed from your selection.`,
      });
      return;
    }
    if (isOrderError(error, ErrorCode.ORDERVERSION_CONFLICT)) {
      orderQuery.refetch();
      seatsQuery.refetch();
      setActionError({ message: 'Your order changed. Review it and confirm again.' });
      return;
    }
    if (
      isOrderError(error, ErrorCode.ORDEREXPIRED) ||
      isOrderError(error, ErrorCode.ORDERINVALID_STATUS)
    ) {
      orderQuery.refetch();
      setActionError({
        message: wizardErrorMessage(error),
        checkoutOrderId: input?.orderId,
      });
      return;
    }
    if (
      isOrderError(error, ErrorCode.ORDERINVALID_SEAT) ||
      isOrderError(error, ErrorCode.ORDERORPHAN_SEAT)
    ) {
      seatsQuery.refetch();
      setActionError({ message: wizardErrorMessage(error), changeSeats: true });
      return;
    }
    const fields = toFieldErrors(error);
    if (Object.keys(fields).length > 0) {
      setFieldErrors({
        name: fields['contact.name'] ?? fields.name,
        email: fields['contact.email'] ?? fields.email,
      });
    }
    setActionError({ message: wizardErrorMessage(error) });
  };

  const applyPayloadIssues = (e: unknown) => {
    const fe = contactFieldErrors(e);
    setFieldErrors(fe);
    setActionError({
      message:
        Object.keys(fe).length > 0
          ? 'Check the highlighted contact fields.'
          : 'Your order details are invalid. Review them and try again.',
    });
  };

  const submitCreate = async () => {
    let payload;
    try {
      payload = buildCreatePayload({ ...selection, contact: contact! });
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
      setActionError({ message: wizardErrorMessage(error) });
      return;
    }
    const hash = payloadHash(payload);
    const stored = readSeatDraft(id)?.idempotency;
    if ((newOrderClosed || lostSeatIds.length > 0) && (!recovering || stored?.payloadHash !== hash))
      return;
    const { key } = resolveIdempotencyKey(stored, hash);
    updateSeatDraft(id, { idempotency: { key, payloadHash: hash } });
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
      clearSeatDraft(id);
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
        concessions: [...(quantities ?? new Map())]
          .map(([cid, q]) => ({ concessionId: cid, quantity: q }))
          .sort((a, b) => a.concessionId.localeCompare(b.concessionId)),
        ...(changeContact && contact ? { contact } : {}),
      });
    } catch (e) {
      applyPayloadIssues(e);
      return;
    }
    try {
      const response = await editPendingOrder(input.orderId, body);
      clearSeatDraft(id);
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
          <h1 className="font-display text-2xl">Select your seats first</h1>
          <p className="text-sm text-muted-foreground">
            Choose seats on the seat map before picking concessions.
          </p>
          <Button asChild variant="secondary">
            <Link to={seatsPath(false)}>Select seats</Link>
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
              <h1 className="font-display text-2xl">This showtime is not available</h1>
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

  if (isStaffAccount) {
    return (
      <main className={headerOffset}>
        <Container className="space-y-4 py-8">
          <Alert>
            <AlertDescription>
              Staff accounts can't book online. Sign out to book as a guest.
            </AlertDescription>
          </Alert>
          <Button asChild variant="secondary">
            <Link to={seatsPath(editMode)}>Change seats</Link>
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
      <h2 className="mb-3 font-medium">Your order</h2>
      {inventoryPending ? (
        <div className="space-y-2" aria-label="Loading order summary">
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
                    {code} × {count}
                  </span>
                  <span>{formatCurrency((prices.get(code ?? '') ?? 0) * count)}</span>
                </li>
              );
            })}
            {[...(quantities ?? new Map())].map(([cid, qty]) => {
              const item = catalog.find((c) => c.id === cid);
              return (
                <li key={cid} className="flex justify-between gap-4">
                  <span className="truncate">
                    {item?.name ?? 'Item'} × {qty}
                  </span>
                  <span>
                    {item && item.effectivePrice > 0
                      ? formatCurrency(item.effectivePrice * qty)
                      : 'Free'}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="mt-3 flex justify-between border-t border-border pt-3 font-medium">
            <span>Estimated total</span>
            <span>{formatCurrency(total)}</span>
          </div>
          <p className="mt-2 text-xs text-subtle-foreground">
            Estimated. The final amount is confirmed by the server.
          </p>
        </>
      )}
      <Button className="mt-4 w-full" disabled={!canSubmit} onClick={onSubmit}>
        {submitting
          ? 'Submitting…'
          : editMode
            ? 'Save changes'
            : recovering
              ? 'Recover order'
              : 'Create order'}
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
            <ArrowLeft className="size-4" /> Change seats
          </Link>
          <div className="flex gap-4 rounded-xl border border-white/10 bg-surface p-4 sm:p-5">
            <MoviePoster
              src={movie.posterUrl}
              alt={`${movie.title} poster`}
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
                  {showtime!.cinema.name} · {showtime!.room.name}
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
                  Seats ({effectiveCodes.length})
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
            <AlertDescription>Online booking has closed for this showtime.</AlertDescription>
          </Alert>
        )}
        {!showtime!.isOnSale && (
          <Alert>
            <AlertDescription>
              {showtime!.salesOpenAt
                ? `Ticket sales open at ${formatDate(showtime!.salesOpenAt)} ${formatTime(showtime!.salesOpenAt)}.`
                : 'Ticket sales are closed for this showtime.'}
            </AlertDescription>
          </Alert>
        )}

        {editMode && orderQuery.isSuccess && !editable && (
          <Alert>
            <AlertDescription>
              This order can no longer be changed.{' '}
              <Link
                to={`/checkout/${encodeURIComponent(input.orderId!)}`}
                className="font-medium underline"
              >
                Go to checkout
              </Link>
            </AlertDescription>
          </Alert>
        )}
        {editMode && orderQuery.isError && isOrderGone(orderQuery.error) && (
          <Alert>
            <AlertDescription>
              This order can no longer be changed.{' '}
              <Link
                to={`/checkout/${encodeURIComponent(input.orderId!)}`}
                className="font-medium underline"
              >
                Go to checkout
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
                Try again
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
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {pricesQuery.isError && (
          <Alert variant="error">
            <AlertDescription className="flex items-center justify-between gap-3">
              <span>
                {pricesQuery.error instanceof ApiError && pricesQuery.error.status === 422
                  ? 'Ticket prices are not available for this showtime.'
                  : getErrorMessage(pricesQuery.error)}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={pricesQuery.isFetching}
                onClick={() => void pricesQuery.refetch()}
              >
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {overLimit && (
          <Alert variant="error">
            <AlertDescription>
              The order limit is {formatCurrency(MAX_ORDER_TOTAL_VND)}. Remove seats or concessions
              to continue.
            </AlertDescription>
          </Alert>
        )}
        {recovering && (
          <Alert>
            <AlertDescription>
              Your last request may have reserved these seats. Retry the same request to recover
              your order.
            </AlertDescription>
          </Alert>
        )}
        {!recovering && lostSeatIds.length > 0 && (
          <Alert variant="error">
            <AlertDescription>
              {unavailableSeats(lostSeatIds)}.{' '}
              <Link to={seatsPath(editMode)} className="font-medium underline">
                Change seats
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {actionError && (
          <Alert variant="error">
            <AlertDescription className="flex items-start justify-between gap-3">
              <span>
                {actionError.message}{' '}
                {actionError.checkoutOrderId && (
                  <Link
                    to={`/checkout/${encodeURIComponent(actionError.checkoutOrderId)}`}
                    className="font-medium underline"
                  >
                    Continue that order
                  </Link>
                )}
                {actionError.changeSeats && (
                  <Link to={seatsPath(editMode)} className="font-medium underline">
                    Change seats
                  </Link>
                )}
              </span>
              <button
                type="button"
                aria-label="Dismiss"
                className="shrink-0 rounded p-1 hover:bg-white/10"
                onClick={() => setActionError(null)}
              >
                <X className="size-4" />
              </button>
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="space-y-8">
            <section>
              <h2 className="mb-1 font-medium">Add concessions</h2>
              <p className="mb-3 text-xs text-subtle-foreground">
                Optional. You can skip this step.
              </p>
              {portionsUsed >= MAX_ORDER_PORTIONS && (
                <Alert className="mb-3">
                  <AlertDescription>
                    Up to {MAX_ORDER_PORTIONS} concession items per order.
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
                    Try again
                  </Button>
                </div>
              ) : (
                <ConcessionPicker
                  items={catalog}
                  unavailableIds={unavailableIds}
                  quantities={quantities ?? new Map()}
                  portionsUsed={portionsUsed}
                  maxPortions={MAX_ORDER_PORTIONS}
                  readOnly={readOnly}
                  onChange={tryAddConcession}
                />
              )}
            </section>

            <section>
              <h2 className="mb-3 font-medium">Contact</h2>
              {editMode && !changeContact ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">Keep current contact details</p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setChangeContact(true)}
                  >
                    Change contact details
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
                      Keep current contact details
                    </button>
                  )}
                  <ContactForm
                    value={contact ?? { name: '', email: '' }}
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
              {effective.size} seat{effective.size === 1 ? '' : 's'} · {formatCurrency(total)}
            </p>
            <p className="truncate text-xs text-subtle-foreground">Estimated total</p>
          </div>
          <Button disabled={!canSubmit} onClick={onSubmit}>
            {editMode ? 'Save changes' : recovering ? 'Recover order' : 'Create order'}
          </Button>
        </div>
      </div>
    </main>
  );
}
