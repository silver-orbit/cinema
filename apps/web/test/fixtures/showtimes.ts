import type { ShowtimePublic } from '@/api/generated/model';

export const CINEMA_A = {
  id: '11111111-1111-1111-1111-111111111111',
  name: 'CTS Central',
  slug: 'cts-central',
  province: 'Ho Chi Minh',
};
export const CINEMA_B = {
  id: '22222222-2222-2222-2222-222222222222',
  name: 'CTS Riverside',
  slug: 'cts-riverside',
  province: 'Ha Noi',
};

export const MOVIE_A = {
  id: 'm-1',
  title: 'Stellar Odyssey',
  slug: 'stellar-odyssey',
  posterUrl: 'https://cdn.example.com/a.jpg',
  ageRating: 'T13',
  durationMinutes: 120,
};
export const MOVIE_B = {
  id: 'm-2',
  title: 'Winter Echoes',
  slug: 'winter-echoes',
  posterUrl: null,
  ageRating: 'P',
  durationMinutes: 98,
};

const VERSION_2D = {
  id: 'v-2d',
  dimension: '2D',
  experience: 'STANDARD',
  audioLanguageCode: 'en',
  subtitleLanguageCode: 'vi',
} as const;
const VERSION_IMAX = {
  id: 'v-imax',
  dimension: '3D',
  experience: 'IMAX',
  audioLanguageCode: 'en',
  subtitleLanguageCode: null,
} as const;

export function makeShowtime(overrides: Partial<ShowtimePublic> & { id: string }): ShowtimePublic {
  return {
    showDate: '2026-06-15',
    startAt: '2026-06-15T19:45:00+07:00',
    endAt: '2026-06-15T21:45:00+07:00',
    salesOpenAt: '2026-06-01T00:00:00+07:00',
    salesCloseAt: '2026-06-15T19:35:00+07:00',
    orderCreationDeadline: '2026-06-15T19:25:00+07:00',
    isOnSale: true,
    phase: 'scheduled',
    cinema: CINEMA_A,
    room: { id: 'room-1', name: 'Room 2' },
    movie: MOVIE_A,
    version: { ...VERSION_2D },
    ...overrides,
  };
}

/** Movie context: MOVIE_A screening at two cinemas, both versions. */
export const movieContextShowtimes = [
  makeShowtime({ id: 'st-1', cinema: CINEMA_A, version: { ...VERSION_2D } }),
  makeShowtime({
    id: 'st-2',
    cinema: CINEMA_A,
    version: { ...VERSION_IMAX },
    startAt: '2026-06-15T21:00:00+07:00',
  }),
  makeShowtime({
    id: 'st-3',
    cinema: CINEMA_B,
    version: { ...VERSION_2D },
    room: { id: 'room-9', name: 'Room 5' },
  }),
];

/** Cinema context: two movies at CINEMA_A. */
export const cinemaContextShowtimes = [
  makeShowtime({ id: 'st-4', movie: MOVIE_A, cinema: CINEMA_A }),
  makeShowtime({ id: 'st-5', movie: MOVIE_B, cinema: CINEMA_A, version: { ...VERSION_IMAX } }),
];

/** Published but not yet on sale (sales open tomorrow). */
export const notOnSaleShowtime = makeShowtime({
  id: 'st-6',
  isOnSale: false,
  salesOpenAt: '2026-06-16T08:00:00+07:00',
  salesCloseAt: '2026-06-16T19:35:00+07:00',
  orderCreationDeadline: '2026-06-16T19:25:00+07:00',
});
