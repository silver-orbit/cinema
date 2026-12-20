import type { ScreeningSeatInventory } from '@/modules/cinemas';
import type { Db } from '@repo/backend/database';
import type { Dimension, Experience } from '@repo/contracts';
import type { Knex } from 'knex';

/**
 * Ports for the public schedule. The `*Ids` methods return subqueries, so visibility rules owned by
 * other modules apply in the same SQL statement, before counting and paging.
 */
export type CatalogVenue = {
  cinema: { id: string; name: string; slug: string; province: string };
  room: { id: string; name: string };
};
export interface CatalogVenues {
  /** Layouts whose room and cinema are active and that still have an active seat. */
  publicLayoutIds(db: Db): Knex.QueryBuilder;
  /** Keyed by room id. */
  venues(db: Db, roomIds: readonly string[]): Promise<Map<string, CatalogVenue>>;
}

export type CatalogFormat = { dimension?: Dimension; experience?: Experience };
export type CatalogFilm = {
  movie: {
    id: string;
    title: string;
    slug: string;
    posterUrl: string | null;
    ageRating: string | null;
    durationMinutes: number | null;
  };
  version: {
    id: string;
    dimension: Dimension;
    experience: Experience;
    audioLanguageCode: string;
    subtitleLanguageCode: string | null;
  };
};
export interface CatalogFilms {
  /** Active versions of published movies, narrowed to a format when one is given. */
  publicVersionIds(db: Db, format: CatalogFormat): Knex.QueryBuilder;
  /** Keyed by version id. */
  films(db: Db, versionIds: readonly string[]): Promise<Map<string, CatalogFilm>>;
}

export interface CatalogSeatInventory {
  getScreeningInventory(showtimeId: string): Promise<ScreeningSeatInventory>;
}
