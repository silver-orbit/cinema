import type { Knex } from 'knex';

/** Demo movies were seeded with the TMDB name, which the genre filter does not know. */
export async function up(db: Knex) {
  await db.raw(`
    UPDATE movies SET genres = array_replace(genres, 'Science Fiction', 'Sci-Fi')
    WHERE 'Science Fiction' = ANY (genres);
  `);
}

/** Nothing to undo: the old name was never a valid genre, and other movies already use `Sci-Fi`. */
export async function down() {}
