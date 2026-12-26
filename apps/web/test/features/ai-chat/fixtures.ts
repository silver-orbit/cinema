import type { ChatCinema, ChatMovie, ChatPrices, ChatShowtime } from '@repo/contracts';

export const movie: ChatMovie = {
  id: 'm-1',
  slug: 'inception',
  title: 'Inception',
  synopsis: null,
  posterUrl: null,
  ageRating: 'T16',
  durationMinutes: 148,
  releaseDate: '2026-12-01',
  genres: ['Sci-Fi'],
  status: 'now_showing',
};

export const showtime: ChatShowtime = {
  id: 'show-1',
  startAt: '2026-12-25T14:00:00.000Z',
  endAt: '2026-12-25T16:28:00.000Z',
  salesOpenAt: '2026-12-22T22:00:00.000Z',
  orderCreationDeadline: '2026-12-25T14:05:00.000Z',
  cinema: { id: 'c1', name: 'Cinova Sài Gòn' },
  movie: { id: 'm-1', title: 'Inception', slug: 'inception', posterUrl: null, ageRating: 'T16' },
  version: { dimension: '2D', experience: 'IMAX' },
};

export const prices: ChatPrices = {
  showtimeId: 'show-1',
  showtime,
  prices: [{ seatTypeCode: 'STANDARD', amount: 85_000 }],
};

export const cinema: ChatCinema = {
  id: 'c1',
  slug: 'cinova-saigon',
  name: 'Cinova Sài Gòn',
  streetAddress: '12 Nguyễn Huệ',
  ward: 'Sài Gòn',
  province: 'TP. Hồ Chí Minh',
  phone: null,
};
