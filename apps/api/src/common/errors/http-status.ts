import { COMMON_ERROR_HTTP_STATUS, RECONCILIATION_ERROR_HTTP_STATUS } from '@repo/backend';
// Import only the error definitions to avoid loading the route group.
import { AUTH_ERROR_HTTP_STATUS } from '@/modules/auth/auth.errors';
import {
  CINEMA_ERROR_HTTP_STATUS,
  LAYOUT_ERROR_HTTP_STATUS,
  ROOM_ERROR_HTTP_STATUS,
  SEAT_ERROR_HTTP_STATUS,
  SEAT_TYPE_ERROR_HTTP_STATUS,
} from '@/modules/cinemas/cinemas.errors';
import { CONCESSION_ERROR_HTTP_STATUS } from '@/modules/concessions/concessions.errors';
import { MOVIE_ERROR_HTTP_STATUS } from '@/modules/movies/movies.errors';
import { ORDER_ERROR_HTTP_STATUS } from '@/modules/orders/orders.errors';
import { PRICING_ERROR_HTTP_STATUS } from '@/modules/pricing/pricing.errors';
import { REFUND_ERROR_HTTP_STATUS } from '@/modules/refunds/refunds.errors';
import { SHOWTIME_ERROR_HTTP_STATUS } from '@/modules/showtimes/showtimes.errors';
import { TICKET_ERROR_HTTP_STATUS } from '@/modules/tickets/tickets.errors';
import { USER_ERROR_HTTP_STATUS } from '@/modules/users/users.errors';

export const MODULE_ERROR_HTTP_STATUS = {
  ...USER_ERROR_HTTP_STATUS,
  ...CINEMA_ERROR_HTTP_STATUS,
  ...ROOM_ERROR_HTTP_STATUS,
  ...LAYOUT_ERROR_HTTP_STATUS,
  ...SEAT_TYPE_ERROR_HTTP_STATUS,
  ...SEAT_ERROR_HTTP_STATUS,
  ...CONCESSION_ERROR_HTTP_STATUS,
  ...MOVIE_ERROR_HTTP_STATUS,
  ...PRICING_ERROR_HTTP_STATUS,
  ...SHOWTIME_ERROR_HTTP_STATUS,
  ...ORDER_ERROR_HTTP_STATUS,
  ...TICKET_ERROR_HTTP_STATUS,
  ...REFUND_ERROR_HTTP_STATUS,
  ...RECONCILIATION_ERROR_HTTP_STATUS,
  ...AUTH_ERROR_HTTP_STATUS,
};

export const ERROR_CODE_HTTP_STATUS = {
  ...COMMON_ERROR_HTTP_STATUS,
  ...MODULE_ERROR_HTTP_STATUS,
};
