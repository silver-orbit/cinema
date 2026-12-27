export type ConcessionSelection = { concessionId: string; quantity: number };
export type BookingContact = { name: string; email: string };
export type BookingIdempotency = { key: string; payloadHash: string };

/** The order being edited; `orderId` is undefined while booking a new one. */
export type BookingFlow = { orderId?: string; version?: number };

/** What the customer chose. `null` means untouched, so pages show their own default. */
export type BookingState = BookingFlow & {
  seatIds: string[] | null;
  concessions: ConcessionSelection[] | null;
  contact: BookingContact | null;
  idempotency: BookingIdempotency | null;
};

export const EMPTY_BOOKING: BookingState = {
  seatIds: null,
  concessions: null,
  contact: null,
  idempotency: null,
};

export const BOOKING_ACTIONS = {
  flowEntered: 'flowEntered',
  seatsChanged: 'seatsChanged',
  seatsLost: 'seatsLost',
  concessionChanged: 'concessionChanged',
  concessionsLost: 'concessionsLost',
  contactChanged: 'contactChanged',
  idempotencyKeySet: 'idempotencyKeySet',
  idempotencyKeyDropped: 'idempotencyKeyDropped',
} as const;

type Actions = typeof BOOKING_ACTIONS;

/** `shown` is the default on screen, used as the base while that part is untouched. */
export type BookingAction =
  | ({ type: Actions['flowEntered'] } & BookingFlow)
  | { type: Actions['seatsChanged']; seatIds: string[] }
  | { type: Actions['seatsLost']; seatIds: string[]; shown: string[] }
  | ({ type: Actions['concessionChanged']; shown: ConcessionSelection[] } & ConcessionSelection)
  | { type: Actions['concessionsLost']; concessionIds: string[]; shown: ConcessionSelection[] }
  | { type: Actions['contactChanged']; contact: BookingContact }
  | ({ type: Actions['idempotencyKeySet'] } & BookingIdempotency)
  | { type: Actions['idempotencyKeyDropped']; key: string };

function sameSeats(a: string[] | null, b: string[]): boolean {
  return a !== null && a.length === b.length && b.every((id) => a.includes(id));
}

function withSeats(state: BookingState, seatIds: string[]): BookingState {
  const idempotency = sameSeats(state.seatIds, seatIds) ? state.idempotency : null;
  return { ...state, seatIds, idempotency };
}

function withQuantity(
  concessions: ConcessionSelection[],
  { concessionId, quantity }: ConcessionSelection,
): ConcessionSelection[] {
  const next = new Map(concessions.map((c) => [c.concessionId, c.quantity]));
  if (quantity <= 0) next.delete(concessionId);
  else next.set(concessionId, quantity);
  return Array.from(next, ([id, q]) => ({ concessionId: id, quantity: q }));
}

export function bookingReducer(state: BookingState, action: BookingAction): BookingState {
  switch (action.type) {
    case BOOKING_ACTIONS.flowEntered: {
      const base = state.orderId === action.orderId ? state : EMPTY_BOOKING;
      return { ...base, orderId: action.orderId, version: action.version };
    }
    case BOOKING_ACTIONS.seatsChanged:
      return withSeats(state, action.seatIds);
    case BOOKING_ACTIONS.seatsLost:
      return withSeats(
        state,
        (state.seatIds ?? action.shown).filter((id) => !action.seatIds.includes(id)),
      );
    case BOOKING_ACTIONS.concessionChanged:
      return { ...state, concessions: withQuantity(state.concessions ?? action.shown, action) };
    case BOOKING_ACTIONS.concessionsLost:
      return {
        ...state,
        concessions: (state.concessions ?? action.shown).filter(
          (c) => !action.concessionIds.includes(c.concessionId),
        ),
      };
    case BOOKING_ACTIONS.contactChanged:
      return { ...state, contact: action.contact };
    case BOOKING_ACTIONS.idempotencyKeySet:
      return { ...state, idempotency: { key: action.key, payloadHash: action.payloadHash } };
    case BOOKING_ACTIONS.idempotencyKeyDropped:
      return state.idempotency?.key === action.key ? { ...state, idempotency: null } : state;
  }
}
