import type { Db } from '@repo/backend/database';
import type { CatalogFilm, CatalogVenue } from './catalog-ports';

/**
 * Names shown next to screenings in the admin schedule. Each method takes a batch of IDs, so a page
 * costs a fixed number of queries. Nothing is filtered by visibility: staff see closed rooms too.
 */
export interface ShowtimeLabels {
  /** Keyed by room id. */
  venues(db: Db, roomIds: readonly string[]): Promise<Map<string, CatalogVenue>>;
  /** Keyed by version id. */
  films(db: Db, versionIds: readonly string[]): Promise<Map<string, CatalogFilm>>;
  /** Layout version number, keyed by layout id. */
  layoutVersions(db: Db, layoutIds: readonly string[]): Promise<Map<string, number>>;
}
