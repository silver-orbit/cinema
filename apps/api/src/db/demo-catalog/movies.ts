import type { Knex } from 'knex';
import catalog from './movies.json';
import { insertNew, seedId } from './seed-rows';

const MOVIES = catalog.map((movie) => ({ ...movie, id: seedId(`tmdb:${movie.tmdb_id}`) }));
export const MOVIE_IDS = MOVIES.map((movie) => movie.id);

/** Movies saved from TMDB, so no API key is needed; only the posters load from its CDN. */
export async function seedMovies(trx: Knex.Transaction, dateAfter: (days: number) => string) {
  const created = await insertNew(
    trx,
    'movies',
    MOVIES.map(({ language: _language, ...movie }, i) => ({
      ...movie,
      slug: `${slugify(movie.title)}-${movie.tmdb_id}`,
      is_featured: i < 5,
      status: 'published',
      age_rating: i < 11 ? 'T16' : 'P',
      // The last five open during the coming week.
      release_date: dateAfter(i < 15 ? -i : i - 12),
    })),
  );
  const versions = MOVIES.filter((movie) => created.has(movie.id)).flatMap(({ id, language }) =>
    [
      { dimension: '2D', experience: 'STANDARD', audio: language, subtitle: 'vi' },
      { dimension: '3D', experience: 'STANDARD', audio: 'vi', subtitle: null },
      { dimension: '2D', experience: 'IMAX', audio: language, subtitle: 'vi' },
    ].map(({ dimension, experience, audio, subtitle }) => ({
      id: seedId(id + dimension + experience),
      movie_id: id,
      dimension,
      experience,
      audio_language_code: audio,
      subtitle_language_code: subtitle,
    })),
  );
  if (versions.length) await trx('movie_versions').insert(versions);
}

function slugify(title: string) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
