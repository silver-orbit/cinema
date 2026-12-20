import type { OnSaleScreenings, PriceListCoverage } from '@/modules/pricing';
import type { Knex } from 'knex';
import { findOnSaleScreenings } from '../model/on-sale-screenings.query';
import type { ScheduleRooms, ScheduleVersions } from './schedule.ports';
import { requiredLabel } from './showtime-labels';

/** Screenings a price change could leave without a price: published and still selling. */
export class OnSaleScreeningsReader implements OnSaleScreenings {
  constructor(
    private readonly rooms: Pick<ScheduleRooms, 'seatTypesByLayout'>,
    private readonly versions: Pick<ScheduleVersions, 'findVersions'>,
  ) {}

  async within(trx: Knex.Transaction, coverages: readonly PriceListCoverage[]) {
    if (!coverages.length) return [];
    const rows = await findOnSaleScreenings(trx, coverages);
    if (!rows.length) return [];

    const [seatTypes, versions] = await Promise.all([
      this.rooms.seatTypesByLayout(trx, [...new Set(rows.map((r) => r.layoutId))], false),
      this.versions.findVersions(trx, [...new Set(rows.map((r) => r.versionId))]),
    ]);
    return rows.map(({ layoutId, versionId, ...row }) => {
      const version = requiredLabel(versions, versionId, 'version', row.id);
      return {
        ...row,
        dimension: version.dimension,
        experience: version.experience,
        seatTypes: seatTypes.get(layoutId) ?? [],
      };
    });
  }
}
