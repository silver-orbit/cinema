import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import { toOffset, toOrderBy } from '@/common/requests';
import type {
  CatalogCinema,
  CatalogCinemaRoom,
  CatalogCinemaSortField,
  ListCatalogCinemasParams,
} from './catalog-cinemas.model';
import { escapeLike } from './cinemas.repository';

const cinemaColumns = [
  'id',
  'name',
  'slug',
  'street_address as streetAddress',
  'ward',
  'province',
  'phone',
];

const roomColumns = ['id', 'name', 'experiences', 'supports_3d as supports3D'];

const SORT_COLUMNS: Record<CatalogCinemaSortField, string> = {
  name: 'name',
  province: 'province',
};

/** Reads only active cinemas and active auditorium summaries; operational fields stay private. */
export class CatalogCinemasRepository {
  constructor(private readonly db: Db) {}

  private visible(db: Db) {
    return db('cinemas').where('status', 'active');
  }

  async list(query: ListCatalogCinemasParams): Promise<Page<CatalogCinema>> {
    const filtered = this.visible(this.db);
    if (query.province) filtered.where('province', query.province);
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      filtered.where((w) =>
        w
          .whereILike('name', pattern)
          .orWhereILike('slug', pattern)
          .orWhereILike('street_address', pattern)
          .orWhereILike('ward', pattern)
          .orWhereILike('province', pattern),
      );
    }
    const { limit, offset } = toOffset(query);

    const [items, total] = await Promise.all([
      filtered
        .clone()
        .select<CatalogCinema[]>(cinemaColumns)
        // `id` last keeps paging stable across ties.
        .orderBy([...toOrderBy(query.sort, SORT_COLUMNS), { column: 'id', order: 'asc' }])
        .limit(limit)
        .offset(offset),
      filtered.clone().count<{ count: string }>({ count: '*' }).first(),
    ]);
    return { items, page: query.page, limit: query.limit, total: Number(total?.count ?? 0) };
  }

  async findBySlug(slug: string): Promise<CatalogCinema | undefined> {
    return this.visible(this.db).where({ slug }).first<CatalogCinema | undefined>(cinemaColumns);
  }

  /** Active auditoriums only, without internal room codes or full seat layouts. */
  async activeRooms(cinemaId: string): Promise<CatalogCinemaRoom[]> {
    return this.db('rooms')
      .where({ cinema_id: cinemaId, status: 'active' })
      .select<CatalogCinemaRoom[]>(roomColumns)
      .orderBy([
        { column: 'name', order: 'asc' },
        { column: 'id', order: 'asc' },
      ]);
  }
}
