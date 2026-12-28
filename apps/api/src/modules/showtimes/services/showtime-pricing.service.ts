import { databaseNow, type DatabaseClock } from '@/db/clock';
import { inCinemaScope, type AuthContext } from '@/common/auth';
import type { Db } from '@repo/backend/database';
import type { ShowtimesRepository } from '../model/showtimes.repository';
import { ShowtimeException } from '../showtimes.errors';
import { isPublicShowtime } from './schedule.policy';
import type { SchedulePricing, ScheduleRooms, ScheduleVersions } from './schedule.ports';

const PRICE_ACCESS = { PUBLIC: 'public', PREVIEW: 'preview' } as const;
type PriceAccess =
  { kind: typeof PRICE_ACCESS.PUBLIC } | { kind: typeof PRICE_ACCESS.PREVIEW; auth: AuthContext };

type PricingDependencies = {
  rooms: Pick<ScheduleRooms, 'seatTypesByLayout'>;
  versions: Pick<ScheduleVersions, 'findVersions'>;
  pricing: Pick<SchedulePricing, 'quote'>;
};

export class ShowtimePricingService {
  constructor(
    private readonly db: Db,
    private readonly repo: ShowtimesRepository,
    private readonly deps: PricingDependencies,
    private readonly clock: DatabaseClock = databaseNow,
  ) {}

  getPublicPrices(id: string) {
    return this.quote(id, { kind: PRICE_ACCESS.PUBLIC });
  }

  previewPrices(id: string, auth: AuthContext) {
    return this.quote(id, { kind: PRICE_ACCESS.PREVIEW, auth });
  }

  private quote(id: string, access: PriceAccess) {
    return this.db.transaction(
      async (trx) => {
        const show = await this.repo.with(trx).findById(id);
        const hidden = () => new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');
        if (!show) throw hidden();
        const isPublic = access.kind === PRICE_ACCESS.PUBLIC;
        const visible = isPublic
          ? isPublicShowtime(show, await this.clock(trx))
          : inCinemaScope(access.auth, show.cinemaId);
        if (!visible) throw hidden();
        const versions = await this.deps.versions.findVersions(trx, [show.movieVersionId]);
        const version = versions.get(show.movieVersionId);
        if (!version || (isPublic && (!version.published || !version.active))) throw hidden();
        const layouts = await this.deps.rooms.seatTypesByLayout(trx, [show.layoutId], isPublic);
        const seats = layouts.get(show.layoutId);
        if (!seats?.length) throw hidden();
        const { cinemaId, showDate } = show;
        const { dimension, experience } = version;
        return this.deps.pricing.quote(trx, { cinemaId, showDate, dimension, experience }, seats);
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }
}
