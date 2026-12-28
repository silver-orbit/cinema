import { COMMON_ERROR_CODE } from '@repo/contracts';
import { i18n, tKey } from '@/i18n';
import { ApiError } from './client';
import { ErrorCode } from './generated/model';

// User-facing text per API error code (docs/architecture/api-contract.md).
// Modules add their codes here, for example 'USER.NOT_FOUND'.
const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: tKey('Cannot reach the server. Check your connection and try again.'),
  [COMMON_ERROR_CODE.VALIDATION]: tKey('Some fields are invalid.'),
  [COMMON_ERROR_CODE.UNAUTHORIZED]: tKey('Please sign in to continue.'),
  [COMMON_ERROR_CODE.FORBIDDEN]: tKey('You do not have permission to do this.'),
  [COMMON_ERROR_CODE.NOT_FOUND]: tKey('We could not find what you were looking for.'),
  [COMMON_ERROR_CODE.CONFLICT]: tKey('This was changed by someone else. Reload and try again.'),
  [COMMON_ERROR_CODE.PAYLOAD_TOO_LARGE]: tKey('The data you sent is too large.'),
  [COMMON_ERROR_CODE.TOO_MANY_REQUESTS]: tKey('Too many requests. Wait a moment and try again.'),
  [COMMON_ERROR_CODE.SERVICE_UNAVAILABLE]: tKey(
    'The service is temporarily unavailable. Please try again later.',
  ),
  [COMMON_ERROR_CODE.GATEWAY_TIMEOUT]: tKey(
    'The payment gateway timed out. Refresh your order status before trying again.',
  ),
  [COMMON_ERROR_CODE.TIMEOUT]: tKey('The request timed out. Please try again.'),
  [ErrorCode.AUTHOTP_INVALID]: tKey('The code is invalid or expired. Please try again.'),
  [ErrorCode.AUTHOTP_ATTEMPTS_EXCEEDED]: tKey(
    'Too many incorrect attempts. Request a new code and try again.',
  ),
  [ErrorCode.AUTHINVALID_CREDENTIALS]: tKey('Incorrect email or password.'),
  [ErrorCode.AUTHACCOUNT_BANNED]: tKey('This account has been locked. Contact support for help.'),
  [ErrorCode.AUTHEMAIL_NOT_VERIFIED]: tKey('Verify your email to continue.'),
  [ErrorCode.USERNOT_FOUND]: tKey('This user could not be found.'),
  [ErrorCode.USEREMAIL_TAKEN]: tKey('This email is already registered. Sign in instead.'),
  [ErrorCode.USEREMAIL_UNCHANGED]: tKey('New email must be different from your current email.'),
  [ErrorCode.USERINVALID_CINEMA]: tKey(
    'Staff and manager accounts must be assigned to a cinema; admin and customer accounts cannot have one.',
  ),
  [ErrorCode.USERCINEMA_NOT_FOUND]: tKey('The selected cinema does not exist or is closed.'),
  [ErrorCode.USERCANNOT_CHANGE_OWN_ROLE]: tKey('You cannot change your own role.'),
  [ErrorCode.USERCANNOT_BAN_SELF]: tKey('You cannot ban your own account.'),
  [ErrorCode.USERALREADY_BANNED]: tKey('This user is already banned.'),
  [ErrorCode.USERALREADY_ACTIVE]: tKey('This user is already active.'),
  [ErrorCode.USERLAST_ADMIN]: tKey('At least one active admin account must remain.'),
  [ErrorCode.AUTHOTP_RESEND_TOO_SOON]: tKey(
    'A code was sent recently. Wait a moment and try again.',
  ),
  [ErrorCode.AUTHGOOGLE_TOKEN_INVALID]: tKey('Google sign-in failed. Please try again.'),
  [ErrorCode.AUTHGOOGLE_EMAIL_NOT_VERIFIED]: tKey('Your Google email is not verified.'),
  [ErrorCode.SEAT_TYPECODE_TAKEN]: tKey('This seat type code is already in use.'),
  [ErrorCode.SEAT_TYPEIN_USE]: tKey(
    'This seat type is used by room layouts or price lists and cannot be changed or deleted.',
  ),
  [ErrorCode.SEAT_TYPENOT_FOUND]: tKey('This seat type no longer exists. The list was refreshed.'),
  [ErrorCode.ROOMNOT_FOUND]: tKey('This room no longer exists or is outside your assigned scope.'),
  [ErrorCode.ROOMCODE_TAKEN]: tKey('This cinema already has a room with that code.'),
  [ErrorCode.ROOMIN_USE]: tKey(
    "Layouts or screenings reference this room, so it can't be deleted.",
  ),
  [ErrorCode.ROOMSCHEDULED]: tKey(
    "This room has running or upcoming screenings, so it can't be deactivated or closed.",
  ),
  [ErrorCode.ROOMCLOSED]: tKey(
    'This operation is not allowed because the room or its cinema is closed.',
  ),
  [ErrorCode.ROOMINVALID_STATUS_TRANSITION]: tKey(
    'That status change is not allowed for this room.',
  ),
  [ErrorCode.ROOMNOT_DRAFT]: tKey('Only draft rooms can be deleted.'),
  [ErrorCode.ROOMNO_PUBLISHED_LAYOUT]: tKey('Publish a seat layout before activating this room.'),
  [ErrorCode.ROOMEMPTY_LAYOUT]: tKey('The published layout has no active seats.'),
  [ErrorCode.LAYOUTROOM_NOT_FOUND]: tKey('This room no longer exists.'),
  [ErrorCode.LAYOUTDRAFT_NOT_FOUND]: tKey('This layout draft no longer exists.'),
  [ErrorCode.LAYOUTCHANGED]: tKey(
    'This layout draft was changed elsewhere. Reload it to continue.',
  ),
  [ErrorCode.LAYOUTINVALID_GRID]: tKey('The grid dimensions are invalid.'),
  [ErrorCode.LAYOUTCLOSED]: tKey('This room or cinema is closed. The layout is read-only.'),
  [ErrorCode.LAYOUTINVALID_SEAT]: tKey('A seat is invalid or overlaps another seat.'),
  [ErrorCode.LAYOUTEMPTY]: tKey('An empty layout cannot be published. Add at least one seat.'),
  [ErrorCode.LAYOUTDRAFT_EXISTS]: tKey('A layout draft already exists for this room.'),
  [ErrorCode.LAYOUTNOT_FOUND]: tKey('This layout no longer exists.'),
  [ErrorCode.AUTHCURRENT_PASSWORD_INVALID]: tKey('Current password is incorrect.'),
  [ErrorCode.AUTHPASSWORD_UNCHANGED]: tKey(
    'New password must be different from your current password.',
  ),
  [ErrorCode.AUTHPASSWORD_NOT_SET]: tKey(
    'This account does not have a password yet. Use Forgot password to set one.',
  ),
  [ErrorCode.AUTHSESSION_NOT_FOUND]: tKey('This device session was already signed out.'),
  [ErrorCode.AUTHCANNOT_REVOKE_CURRENT_SESSION]: tKey('Use Sign out to end your current session.'),
  [ErrorCode.CINEMANOT_FOUND]: tKey(
    'This cinema no longer exists or is outside your assigned scope.',
  ),
  [ErrorCode.CINEMASLUG_TAKEN]: tKey('This slug is already in use by another cinema.'),
  [ErrorCode.CINEMAIN_USE]: tKey(
    'This cinema cannot be closed or deleted while rooms, assigned employees, screenings or related records still reference it.',
  ),
  [ErrorCode.CINEMASCHEDULED]: tKey(
    'Cancel or finish running and upcoming screenings before deactivating or closing this cinema.',
  ),
  [ErrorCode.CINEMACLOSED]: tKey('Closed cinemas are read-only and cannot be modified.'),
  [ErrorCode.CINEMAINVALID_STATUS_TRANSITION]: tKey(
    'This status change is not allowed from the current cinema status.',
  ),
  [ErrorCode.CINEMANOT_DRAFT]: tKey('Only draft cinemas can be deleted.'),
  [ErrorCode.CONCESSIONNOT_FOUND]: tKey('This concession no longer exists.'),
  [ErrorCode.CONCESSIONCODE_TAKEN]: tKey('This concession code is already in use.'),
  [ErrorCode.CONCESSIONIN_USE]: tKey(
    'This concession is referenced by cinema offerings or orders and cannot be deleted.',
  ),
  [ErrorCode.CONCESSIONCINEMA_CLOSED]: tKey(
    'This cinema is closed and its concession offerings cannot be modified.',
  ),
  [ErrorCode.MOVIENOT_FOUND]: tKey('This movie no longer exists.'),
  [ErrorCode.MOVIESLUG_TAKEN]: tKey('This slug is already in use by another movie.'),
  [ErrorCode.MOVIETMDB_TAKEN]: tKey('A movie with this TMDB ID already exists.'),
  [ErrorCode.MOVIEINCOMPLETE]: tKey(
    'Complete the required publishing fields and keep an active version before publishing.',
  ),
  [ErrorCode.MOVIENOT_DRAFT]: tKey(
    'Only draft movies can be deleted. Archive published movies instead.',
  ),
  [ErrorCode.MOVIENOT_PUBLISHED]: tKey('Only published movies can be archived.'),
  [ErrorCode.MOVIEIN_USE]: tKey(
    'This movie cannot be deleted while versions or screenings still reference it.',
  ),
  [ErrorCode.MOVIE_VERSIONNOT_FOUND]: tKey('This movie version no longer exists.'),
  [ErrorCode.MOVIE_VERSIONDUPLICATE]: tKey(
    'This movie already has a version with the same format and languages.',
  ),
  [ErrorCode.MOVIE_VERSIONIN_USE]: tKey(
    'This version is used by screenings, so it cannot be changed or removed.',
  ),
  [ErrorCode.MOVIE_VERSIONSCHEDULED]: tKey(
    "This version has running or upcoming screenings, so it can't be deactivated.",
  ),
  [ErrorCode.MOVIE_VERSIONLAST_ACTIVE]: tKey(
    'A published movie must keep at least one active version.',
  ),
  [ErrorCode.MOVIESCHEDULED]: tKey(
    'Cancel or finish running and upcoming screenings before completing this action.',
  ),
  [ErrorCode.SHOWTIMENOT_FOUND]: tKey(
    'This screening does not exist or is outside your assigned scope.',
  ),
  [ErrorCode.SHOWTIMEROOM_NOT_FOUND]: tKey('This room no longer exists or is outside your scope.'),
  [ErrorCode.SHOWTIMEVERSION_NOT_FOUND]: tKey('This movie version no longer exists.'),
  [ErrorCode.SHOWTIMEDUPLICATE_START]: tKey(
    'This movie version already starts at this cinema at that time. Choose another start time.',
  ),
  [ErrorCode.SHOWTIMESCHEDULE_CONFLICT]: tKey(
    'This room is already booked at this time (including cleanup). Choose another time or room.',
  ),
  [ErrorCode.SHOWTIMEINVALID_STATUS]: tKey(
    'That action is not allowed while the screening has this status.',
  ),
  [ErrorCode.SHOWTIMESALES_LOCKED]: tKey(
    'Sales already opened. The opening time can no longer be changed.',
  ),
  [ErrorCode.SHOWTIMEALREADY_STARTED]: tKey(
    'The screening has already started and can no longer be cancelled.',
  ),
  [ErrorCode.SHOWTIMEHAS_BOOKINGS]: tKey(
    'This screening has sold or held seats and cannot be cancelled.',
  ),
  [ErrorCode.SHOWTIMEINVALID_TIME]: tKey('Check the date, start time and sales opening.'),
  [ErrorCode.SHOWTIMEINVALID_ROOM]: tKey(
    'Pick an active room with a published layout and active seats.',
  ),
  [ErrorCode.SHOWTIMEINVALID_VERSION]: tKey('Pick an active version of a published movie.'),
  [ErrorCode.SHOWTIMEFORMAT_MISMATCH]: tKey(
    'This room does not support the selected format (experience or 3D).',
  ),
  [ErrorCode.SHOWTIMEMISSING_PRICE]: tKey(
    'No base price covers this screening. Set up a price list before publishing.',
  ),
  [ErrorCode.PRICINGNO_MATCH]: tKey(
    'No base price matches this screening. Publishing will fail until a price list covers it.',
  ),
  [ErrorCode.PRICE_LISTNOT_FOUND]: tKey('This price list no longer exists.'),
  [ErrorCode.PRICE_LISTCINEMA_NOT_FOUND]: tKey('This cinema no longer exists.'),
  [ErrorCode.PRICE_LISTSEAT_TYPE_NOT_FOUND]: tKey('One or more seat types are unknown.'),
  [ErrorCode.PRICE_LISTINVALID_DATES]: tKey('Check the start and end dates.'),
  [ErrorCode.PRICE_LISTOVERLAP]: tKey(
    'Another active price list for this scope covers some of these dates.',
  ),
  [ErrorCode.PRICE_LISTIN_USE]: tKey(
    'An on-sale published screening would lose a base price. Keep the prices or change the dates instead.',
  ),
  [ErrorCode.ORDERNOT_FOUND]: tKey('This order could not be found or belongs to another session.'),
  [ErrorCode.ORDERGUEST_SESSION_REQUIRED]: tKey(
    'Your checkout session is missing or expired. Please start from seat selection again.',
  ),
  [ErrorCode.ORDERSEAT_UNAVAILABLE]: tKey(
    'One or more selected seats are no longer available. Reloading your bill.',
  ),
  [ErrorCode.ORDERALREADY_OPEN]: tKey('You already have an open order for this screening.'),
  [ErrorCode.ORDERIDEMPOTENCY_CONFLICT]: tKey(
    'This request conflicts with an earlier submission. Reloading your bill.',
  ),
  [ErrorCode.ORDERVERSION_CONFLICT]: tKey(
    'This order was updated elsewhere. Reloading your latest bill.',
  ),
  [ErrorCode.ORDERINVALID_STATUS]: tKey(
    'This order can no longer be changed or paid in its current status. Reloading your bill.',
  ),
  [ErrorCode.ORDERTICKETS_NOT_ISSUED]: tKey('Tickets have not been issued for this order yet.'),
  [ErrorCode.ORDERCONCESSIONS_COLLECTED]: tKey(
    'Concessions for this order have already been handed over.',
  ),
  [ErrorCode.ORDERNO_CONCESSIONS]: tKey('This order does not include any concessions.'),
  [ErrorCode.ORDEROUTSIDE_COLLECTION_WINDOW]: tKey(
    'Concessions can only be handed over within 24 hours before the screening until it ends.',
  ),
  [ErrorCode.ORDERALREADY_PAID]: tKey(
    'This order has already been paid, so it was not cancelled. Reloading your order status.',
  ),
  [ErrorCode.ORDERCANCEL_UNCONFIRMED]: tKey(
    'The payment provider has not confirmed the cancellation. Your seats are still held. Please try again in a moment.',
  ),
  [ErrorCode.ORDERPRICE_CHANGED]: tKey(
    'Prices changed since this bill was created. We reloaded your updated bill. Please review the new total before paying.',
  ),
  [ErrorCode.ORDEREXPIRED]: tKey('This reservation has expired. Reloading your order status.'),
  [ErrorCode.ORDERPAYMENT_EXPIRED]: tKey('Checkout has closed. Reloading your order status.'),
  [ErrorCode.ORDERSALES_CLOSED]: tKey('Ticket sales for this screening have closed.'),
  [ErrorCode.ORDERINVALID_SEAT]: tKey(
    'One or more selected seats are no longer valid for this screening.',
  ),
  [ErrorCode.ORDERORPHAN_SEAT]: tKey(
    'These seats would leave a single seat empty on its own. Choose other seats.',
  ),
  [ErrorCode.ORDERCONCESSION_UNAVAILABLE]: tKey(
    'One or more selected concessions are no longer available.',
  ),
  [ErrorCode.ORDERINVALID_TOTAL]: tKey(
    'Check your bill. Online payment requires a total between 1 and 10,000,000 VND.',
  ),
  [ErrorCode.ORDERCANCELLATION_CLOSED]: tKey(
    'The cancellation window has closed. Reloading your order.',
  ),
  [ErrorCode.ORDERALREADY_USED]: tKey(
    'This booking can no longer be cancelled because a ticket was checked in or concessions were collected. Reloading your order.',
  ),
  'PAYMENT.AMOUNT_MISMATCH': tKey(
    'The order total changed before payment could start. Reloading your latest bill.',
  ),
  'PAYMENT.ORDER_EXPIRED': tKey('This payment window has expired. Reloading your order status.'),
  [ErrorCode.REFUNDNOT_FOUND]: tKey('This refund request could not be found.'),
  [ErrorCode.REFUNDINVALID_STATUS]: tKey(
    'This refund request has already been processed or updated. Reloading your order.',
  ),
  [ErrorCode.REFUNDACCOUNT_CHANGED]: tKey(
    'The receiving account was updated elsewhere. Reloading the latest details.',
  ),
  [ErrorCode.REFUNDTRANSFER_NOTE_MISMATCH]: tKey(
    'The transfer note does not match the payment record.',
  ),
  [ErrorCode.RECONCILIATIONNOT_FOUND]: tKey('This reconciliation case could not be found.'),
  [ErrorCode.RECONCILIATIONALREADY_CLOSED]: tKey(
    'This reconciliation case has already been closed. Reloading the latest details.',
  ),
};

const FALLBACK = tKey('Something went wrong. Please try again.');

function hasMessage(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(MESSAGES, code);
}

function translateErrorKey(key: string): string {
  // i18n-dynamic
  return i18n.t(key, { ns: 'common' });
}

/** Message to show the user for any error thrown by a query or mutation. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      (error.status === 429 || error.code === COMMON_ERROR_CODE.TOO_MANY_REQUESTS) &&
      error.retryAfterSeconds !== undefined
    ) {
      return i18n.t('Too many requests. Try again in {{count}} second.', {
        ns: 'common',
        count: error.retryAfterSeconds,
      });
    }
    if (hasMessage(error.code)) return translateErrorKey(MESSAGES[error.code]);
    if (error.code.startsWith('PAYMENT.')) {
      return error.status === 504
        ? translateErrorKey(MESSAGES[COMMON_ERROR_CODE.GATEWAY_TIMEOUT])
        : translateErrorKey(MESSAGES[COMMON_ERROR_CODE.SERVICE_UNAVAILABLE]);
    }
    return translateErrorKey(FALLBACK);
  }
  return translateErrorKey(FALLBACK);
}

/** Message for the code of one item in a batch error, if the code has its own text. */
export const messageForCode = (code: string | undefined) =>
  code && hasMessage(code) ? translateErrorKey(MESSAGES[code]) : undefined;

/** Field errors of a VALIDATION response as `{ field: message }`, ready for a form. */
export function toFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};

  const fields: Record<string, string> = {};
  for (const detail of error.errors) {
    if (detail.field && !(detail.field in fields)) fields[detail.field] = detail.message;
  }
  return fields;
}
