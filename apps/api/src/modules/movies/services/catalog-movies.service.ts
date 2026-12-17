import type { ListCatalogMoviesParams } from '../model/catalog-movies.model';
import type { CatalogMoviesRepository } from '../model/catalog-movies.repository';
import { MovieException } from '../movies.errors';
import { todayInVietnam } from './catalog-movies.policy';

/** Public, chain-wide and read-only. `clock` is injectable so tests can stand on a release date. */
export class CatalogMoviesService {
  constructor(
    private readonly repo: CatalogMoviesRepository,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Without a sort, coming soon lists the nearest release first and everything else the newest. */
  async list(query: ListCatalogMoviesParams) {
    const today = todayInVietnam(this.clock());
    const sort: ListCatalogMoviesParams['sort'] = query.sort.length
      ? query.sort
      : [query.status === 'coming_soon' ? 'releaseDate:asc' : 'releaseDate:desc'];
    const page = await this.repo.list({ ...query, sort }, today);
    return { ...page, today };
  }

  /** A blank query matches nothing rather than every movie. */
  async suggestions(q: string, limit: number) {
    return q ? this.repo.suggestions(q, limit) : [];
  }

  /** A draft, archived or unknown slug is the same 404. */
  async get(slug: string) {
    const today = todayInVietnam(this.clock());
    const movie = await this.repo.findBySlug(slug);
    if (!movie) throw new MovieException('MOVIE.NOT_FOUND', 'Movie not found');
    return { movie, formats: await this.repo.activeFormats(movie.id), today };
  }
}
