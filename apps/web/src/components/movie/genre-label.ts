import type { MovieGenre } from '@repo/contracts';
import { i18n, tKey } from '@/i18n';

const GENRE_LABELS: Record<MovieGenre, string> = {
  Action: tKey('Action'),
  Adventure: tKey('Adventure'),
  Animation: tKey('Animation'),
  Comedy: tKey('Comedy'),
  Crime: tKey('Crime'),
  Documentary: tKey('Documentary'),
  Drama: tKey('Drama'),
  Family: tKey('Family'),
  Fantasy: tKey('Fantasy'),
  History: tKey('History'),
  Horror: tKey('Horror'),
  Music: tKey('Music'),
  Mystery: tKey('Mystery'),
  Romance: tKey('Romance'),
  'Sci-Fi': tKey('Sci-Fi'),
  'TV Movie': tKey('TV Movie'),
  Thriller: tKey('Thriller'),
  War: tKey('War'),
  Western: tKey('Western'),
};

/** Genre name for display; URLs and API values stay in English. */
export function genreLabel(genre: string): string {
  return i18n.t(GENRE_LABELS[genre as MovieGenre] ?? genre, { ns: 'common' });
}
