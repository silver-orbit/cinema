import { COMMON_ERROR_CODE } from '@repo/contracts';
import { ApiError } from './client';
import { ErrorCode } from './generated/model';

// User-facing text per API error code (docs/architecture/api-contract.md).
// Modules add their codes here, for example 'USER.NOT_FOUND'.
const MESSAGES: Record<string, string> = {
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  [COMMON_ERROR_CODE.VALIDATION]: 'Some fields are invalid.',
  [COMMON_ERROR_CODE.UNAUTHORIZED]: 'Please sign in to continue.',
  [COMMON_ERROR_CODE.FORBIDDEN]: 'You do not have permission to do this.',
  [COMMON_ERROR_CODE.NOT_FOUND]: 'We could not find what you were looking for.',
  [COMMON_ERROR_CODE.CONFLICT]: 'This was changed by someone else. Reload and try again.',
  [COMMON_ERROR_CODE.PAYLOAD_TOO_LARGE]: 'The data you sent is too large.',
  [COMMON_ERROR_CODE.TOO_MANY_REQUESTS]: 'Too many requests. Wait a moment and try again.',
  [COMMON_ERROR_CODE.SERVICE_UNAVAILABLE]:
    'The service is temporarily unavailable. Please try again later.',
  [COMMON_ERROR_CODE.GATEWAY_TIMEOUT]:
    'The payment gateway timed out. Refresh your order status before trying again.',
  [COMMON_ERROR_CODE.TIMEOUT]: 'The request timed out. Please try again.',
  [ErrorCode.AUTHOTP_INVALID]: 'The code is invalid or expired. Please try again.',
  [ErrorCode.AUTHOTP_ATTEMPTS_EXCEEDED]:
    'Too many incorrect attempts. Request a new code and try again.',
  [ErrorCode.AUTHINVALID_CREDENTIALS]: 'Incorrect email or password.',
  [ErrorCode.AUTHACCOUNT_BANNED]: 'This account has been locked. Contact support for help.',
  [ErrorCode.AUTHEMAIL_NOT_VERIFIED]: 'Verify your email to continue.',
  [ErrorCode.USERNOT_FOUND]: 'This user could not be found.',
  [ErrorCode.USEREMAIL_TAKEN]: 'This email is already registered. Sign in instead.',
  [ErrorCode.USEREMAIL_UNCHANGED]: 'New email must be different from your current email.',
  [ErrorCode.USERINVALID_CINEMA]:
    'Staff and manager accounts must be assigned to a cinema; admin and customer accounts cannot have one.',
  [ErrorCode.USERCINEMA_NOT_FOUND]: 'The selected cinema does not exist or is closed.',
  [ErrorCode.USERCANNOT_CHANGE_OWN_ROLE]: 'You cannot change your own role.',
  [ErrorCode.USERCANNOT_BAN_SELF]: 'You cannot ban your own account.',
  [ErrorCode.USERALREADY_BANNED]: 'This user is already banned.',
  [ErrorCode.USERALREADY_ACTIVE]: 'This user is already active.',
  [ErrorCode.USERLAST_ADMIN]: 'At least one active admin account must remain.',
  [ErrorCode.AUTHOTP_RESEND_TOO_SOON]: 'A code was sent recently. Wait a moment and try again.',
  [ErrorCode.AUTHGOOGLE_TOKEN_INVALID]: 'Google sign-in failed. Please try again.',
  [ErrorCode.AUTHGOOGLE_EMAIL_NOT_VERIFIED]: 'Your Google email is not verified.',
  [ErrorCode.SEAT_TYPECODE_TAKEN]: 'This seat type code is already in use.',
  [ErrorCode.SEAT_TYPEIN_USE]:
    'This seat type is used by room layouts or price lists and cannot be changed or deleted.',
  [ErrorCode.SEAT_TYPENOT_FOUND]: 'This seat type no longer exists. The list was refreshed.',
  [ErrorCode.ROOMNOT_FOUND]: 'This room no longer exists or is outside your assigned scope.',
  [ErrorCode.ROOMCODE_TAKEN]: 'This cinema already has a room with that code.',
  [ErrorCode.ROOMIN_USE]: "Layouts or screenings reference this room, so it can't be deleted.",
  [ErrorCode.ROOMSCHEDULED]:
    "This room has running or upcoming screenings, so it can't be deactivated or closed.",
  [ErrorCode.ROOMCLOSED]: 'This operation is not allowed because the room or its cinema is closed.',
  [ErrorCode.ROOMINVALID_STATUS_TRANSITION]: 'That status change is not allowed for this room.',
  [ErrorCode.ROOMNOT_DRAFT]: 'Only draft rooms can be deleted.',
  [ErrorCode.ROOMNO_PUBLISHED_LAYOUT]: 'Publish a seat layout before activating this room.',
  [ErrorCode.ROOMEMPTY_LAYOUT]: 'The published layout has no active seats.',
  [ErrorCode.LAYOUTROOM_NOT_FOUND]: 'This room no longer exists.',
  [ErrorCode.LAYOUTDRAFT_NOT_FOUND]: 'This layout draft no longer exists.',
  [ErrorCode.LAYOUTCHANGED]: 'This layout draft was changed elsewhere. Reload it to continue.',
  [ErrorCode.LAYOUTINVALID_GRID]: 'The grid dimensions are invalid.',
  [ErrorCode.LAYOUTCLOSED]: 'This room or cinema is closed. The layout is read-only.',
  [ErrorCode.LAYOUTINVALID_SEAT]: 'A seat is invalid or overlaps another seat.',
  [ErrorCode.LAYOUTEMPTY]: 'An empty layout cannot be published. Add at least one seat.',
  [ErrorCode.LAYOUTDRAFT_EXISTS]: 'A layout draft already exists for this room.',
  [ErrorCode.LAYOUTNOT_FOUND]: 'This layout no longer exists.',
  [ErrorCode.AUTHCURRENT_PASSWORD_INVALID]: 'Current password is incorrect.',
  [ErrorCode.AUTHPASSWORD_UNCHANGED]: 'New password must be different from your current password.',
  [ErrorCode.AUTHPASSWORD_NOT_SET]:
    'This account does not have a password yet. Use Forgot password to set one.',
  [ErrorCode.AUTHSESSION_NOT_FOUND]: 'This device session was already signed out.',
  [ErrorCode.AUTHCANNOT_REVOKE_CURRENT_SESSION]: 'Use Sign out to end your current session.',
  [ErrorCode.CINEMANOT_FOUND]: 'This cinema no longer exists or is outside your assigned scope.',
  [ErrorCode.CINEMASLUG_TAKEN]: 'This slug is already in use by another cinema.',
  [ErrorCode.CINEMAIN_USE]:
    'This cinema cannot be closed or deleted while rooms, assigned employees, screenings or related records still reference it.',
  [ErrorCode.CINEMASCHEDULED]:
    'Cancel or finish running and upcoming screenings before deactivating or closing this cinema.',
  [ErrorCode.CINEMACLOSED]: 'Closed cinemas are read-only and cannot be modified.',
  [ErrorCode.CINEMAINVALID_STATUS_TRANSITION]:
    'This status change is not allowed from the current cinema status.',
  [ErrorCode.CINEMANOT_DRAFT]: 'Only draft cinemas can be deleted.',
  [ErrorCode.CONCESSIONNOT_FOUND]: 'This concession no longer exists.',
  [ErrorCode.CONCESSIONCODE_TAKEN]: 'This concession code is already in use.',
  [ErrorCode.CONCESSIONIN_USE]:
    'This concession is referenced by cinema offerings or orders and cannot be deleted.',
  [ErrorCode.CONCESSIONCINEMA_CLOSED]:
    'This cinema is closed and its concession offerings cannot be modified.',
  [ErrorCode.MOVIENOT_FOUND]: 'This movie no longer exists.',
  [ErrorCode.MOVIESLUG_TAKEN]: 'This slug is already in use by another movie.',
  [ErrorCode.MOVIETMDB_TAKEN]: 'A movie with this TMDB ID already exists.',
  [ErrorCode.MOVIEINCOMPLETE]:
    'Complete the required publishing fields and keep an active version before publishing.',
  [ErrorCode.MOVIENOT_DRAFT]: 'Only draft movies can be deleted. Archive published movies instead.',
  [ErrorCode.MOVIENOT_PUBLISHED]: 'Only published movies can be archived.',
  [ErrorCode.MOVIEIN_USE]:
    'This movie cannot be deleted while versions or screenings still reference it.',
  [ErrorCode.MOVIE_VERSIONNOT_FOUND]: 'This movie version no longer exists.',
  [ErrorCode.MOVIE_VERSIONDUPLICATE]:
    'This movie already has a version with the same format and languages.',
  [ErrorCode.MOVIE_VERSIONIN_USE]:
    'This version is used by screenings, so it cannot be changed or removed.',
  [ErrorCode.MOVIE_VERSIONSCHEDULED]:
    "This version has running or upcoming screenings, so it can't be deactivated.",
  [ErrorCode.MOVIE_VERSIONLAST_ACTIVE]: 'A published movie must keep at least one active version.',
  [ErrorCode.MOVIESCHEDULED]:
    'Cancel or finish running and upcoming screenings before completing this action.',
  [ErrorCode.SHOWTIMENOT_FOUND]: 'This screening does not exist or is outside your assigned scope.',
  [ErrorCode.SHOWTIMEROOM_NOT_FOUND]: 'This room no longer exists or is outside your scope.',
  [ErrorCode.SHOWTIMEVERSION_NOT_FOUND]: 'This movie version no longer exists.',
  [ErrorCode.SHOWTIMEDUPLICATE_START]:
    'This movie version already starts at this cinema at that time. Choose another start time.',
  [ErrorCode.SHOWTIMESCHEDULE_CONFLICT]:
    'This room is already booked at this time (including cleanup). Choose another time or room.',
  [ErrorCode.SHOWTIMEINVALID_STATUS]:
    'That action is not allowed while the screening has this status.',
  [ErrorCode.SHOWTIMESALES_LOCKED]:
    'Sales already opened. The opening time can no longer be changed.',
  [ErrorCode.SHOWTIMEALREADY_STARTED]:
    'The screening has already started and can no longer be cancelled.',
  [ErrorCode.SHOWTIMEHAS_BOOKINGS]:
    'This screening has sold or held seats and cannot be cancelled.',
  [ErrorCode.SHOWTIMEINVALID_TIME]: 'Check the date, start time and sales opening.',
  [ErrorCode.SHOWTIMEINVALID_ROOM]: 'Pick an active room with a published layout and active seats.',
  [ErrorCode.SHOWTIMEINVALID_VERSION]: 'Pick an active version of a published movie.',
  [ErrorCode.SHOWTIMEFORMAT_MISMATCH]:
    'This room does not support the selected format (experience or 3D).',
  [ErrorCode.SHOWTIMEMISSING_PRICE]:
    'No base price covers this screening. Set up a price list before publishing.',
  [ErrorCode.PRICINGNO_MATCH]:
    'No base price matches this screening. Publishing will fail until a price list covers it.',
  [ErrorCode.PRICE_LISTNOT_FOUND]: 'This price list no longer exists.',
  [ErrorCode.PRICE_LISTCINEMA_NOT_FOUND]: 'This cinema no longer exists.',
  [ErrorCode.PRICE_LISTSEAT_TYPE_NOT_FOUND]: 'One or more seat types are unknown.',
  [ErrorCode.PRICE_LISTINVALID_DATES]: 'Check the start and end dates.',
  [ErrorCode.PRICE_LISTOVERLAP]:
    'Another active price list for this scope covers some of these dates.',
  [ErrorCode.PRICE_LISTIN_USE]:
    'An on-sale published screening would lose a base price. Keep the prices or change the dates instead.',
  [ErrorCode.ORDERNOT_FOUND]: 'This order could not be found or belongs to another session.',
  [ErrorCode.ORDERGUEST_SESSION_REQUIRED]:
    'Your checkout session is missing or expired. Please start from seat selection again.',
  [ErrorCode.ORDERSEAT_UNAVAILABLE]:
    'One or more selected seats are no longer available. Reloading your bill.',
  [ErrorCode.ORDERALREADY_OPEN]: 'You already have an open order for this screening.',
  [ErrorCode.ORDERIDEMPOTENCY_CONFLICT]:
    'This request conflicts with an earlier submission. Reloading your bill.',
  [ErrorCode.ORDERVERSION_CONFLICT]:
    'This order was updated elsewhere. Reloading your latest bill.',
  [ErrorCode.ORDERINVALID_STATUS]:
    'This order can no longer be changed or paid in its current status. Reloading your bill.',
  [ErrorCode.ORDERTICKETS_NOT_ISSUED]: 'Tickets have not been issued for this order yet.',
  [ErrorCode.ORDERCONCESSIONS_COLLECTED]:
    'Concessions for this order have already been handed over.',
  [ErrorCode.ORDERNO_CONCESSIONS]: 'This order does not include any concessions.',
  [ErrorCode.ORDEROUTSIDE_COLLECTION_WINDOW]:
    'Concessions can only be handed over within 24 hours before the screening until it ends.',
  [ErrorCode.ORDERALREADY_PAID]:
    'This order has already been paid, so it was not cancelled. Reloading your order status.',
  [ErrorCode.ORDERCANCEL_UNCONFIRMED]:
    'The payment provider has not confirmed the cancellation. Your seats are still held. Please try again in a moment.',
  [ErrorCode.ORDERPRICE_CHANGED]:
    'Prices changed since this bill was created. We reloaded your updated bill. Please review the new total before paying.',
  [ErrorCode.ORDEREXPIRED]: 'This reservation has expired. Reloading your order status.',
  [ErrorCode.ORDERPAYMENT_EXPIRED]: 'Checkout has closed. Reloading your order status.',
  [ErrorCode.ORDERSALES_CLOSED]: 'Ticket sales for this screening have closed.',
  [ErrorCode.ORDERINVALID_SEAT]:
    'One or more selected seats are no longer valid for this screening.',
  [ErrorCode.ORDERORPHAN_SEAT]:
    'These seats would leave a single seat empty on its own. Choose other seats.',
  [ErrorCode.ORDERCONCESSION_UNAVAILABLE]:
    'One or more selected concessions are no longer available.',
  [ErrorCode.ORDERINVALID_TOTAL]:
    'Check your bill. Online payment requires a total between 1 and 10,000,000 VND.',
  [ErrorCode.ORDERCANCELLATION_CLOSED]: 'The cancellation window has closed. Reloading your order.',
  [ErrorCode.ORDERALREADY_USED]:
    'This booking can no longer be cancelled because a ticket was checked in or concessions were collected. Reloading your order.',
  'PAYMENT.AMOUNT_MISMATCH':
    'The order total changed before payment could start. Reloading your latest bill.',
  'PAYMENT.ORDER_EXPIRED': 'This payment window has expired. Reloading your order status.',
  [ErrorCode.REFUNDNOT_FOUND]: 'This refund request could not be found.',
  [ErrorCode.REFUNDINVALID_STATUS]:
    'This refund request has already been processed or updated. Reloading your order.',
  [ErrorCode.REFUNDACCOUNT_CHANGED]:
    'The receiving account was updated elsewhere. Reloading the latest details.',
  [ErrorCode.REFUNDTRANSFER_NOTE_MISMATCH]: 'The transfer note does not match the payment record.',
};

const FALLBACK = 'Something went wrong. Please try again.';

/** Message to show the user for any error thrown by a query or mutation. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      (error.status === 429 || error.code === COMMON_ERROR_CODE.TOO_MANY_REQUESTS) &&
      error.retryAfterSeconds !== undefined
    ) {
      const unit = error.retryAfterSeconds === 1 ? 'second' : 'seconds';
      return `Too many requests. Try again in ${error.retryAfterSeconds} ${unit}.`;
    }
    if (error.code in MESSAGES) return MESSAGES[error.code];
    if (error.code.startsWith('PAYMENT.')) {
      return error.status === 504
        ? MESSAGES[COMMON_ERROR_CODE.GATEWAY_TIMEOUT]
        : MESSAGES[COMMON_ERROR_CODE.SERVICE_UNAVAILABLE];
    }
    return FALLBACK;
  }
  return FALLBACK;
}

/** Message for the code of one item in a batch error, if the code has its own text. */
export const messageForCode = (code: string | undefined) => code && MESSAGES[code];

/** Field errors of a VALIDATION response as `{ field: message }`, ready for a form. */
export function toFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};

  const fields: Record<string, string> = {};
  for (const detail of error.errors) {
    if (detail.field && !(detail.field in fields)) fields[detail.field] = detail.message;
  }
  return fields;
}
