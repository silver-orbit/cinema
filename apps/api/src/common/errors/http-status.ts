import { COMMON_ERROR_HTTP_STATUS } from '@repo/backend';
// Import only the error definitions to avoid loading the route group.
import { AUTH_ERROR_HTTP_STATUS } from '@/modules/auth/auth.errors';
import { CINEMA_ERROR_HTTP_STATUS } from '@/modules/cinemas/cinemas.errors';
import { LAYOUT_ERROR_HTTP_STATUS } from '@/modules/cinemas/layout.errors';
import { ROOM_ERROR_HTTP_STATUS } from '@/modules/cinemas/rooms.errors';
import { SEAT_TYPE_ERROR_HTTP_STATUS } from '@/modules/cinemas/seat-types.errors';
import { SEAT_ERROR_HTTP_STATUS } from '@/modules/cinemas/seats.errors';
import { CONCESSION_ERROR_HTTP_STATUS } from '@/modules/concessions/concessions.errors';
import { MOVIE_ERROR_HTTP_STATUS } from '@/modules/movies/movies.errors';
import { ORDER_ERROR_HTTP_STATUS } from '@/modules/orders/orders.errors';
import { PRICING_ERROR_HTTP_STATUS } from '@/modules/pricing/pricing.errors';
import { SHOWTIME_ERROR_HTTP_STATUS } from '@/modules/showtimes/showtimes.errors';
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
  ...AUTH_ERROR_HTTP_STATUS,
};

export const ERROR_CODE_HTTP_STATUS = {
  ...COMMON_ERROR_HTTP_STATUS,
  ...MODULE_ERROR_HTTP_STATUS,
};
