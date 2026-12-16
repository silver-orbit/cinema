import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { inCinemaScope, scopeToCinema, type AuthContext } from '@/common/auth';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import type { Showtime } from '../model/showtimes.model';
import type { ShowtimesRepository } from '../model/showtimes.repository';
import { ShowtimeException } from '../showtimes.errors';
import type { ScheduleRooms, ScheduleVersions, SchedulePricing } from './schedule-ports';
import {
  assertFuture,
  changeSalesOpenAt,
  checkSalesOpenAt,
  defaultSalesOpenAt,
  isPublicShowtime,
  requireSchedule,
  scheduleTimes,
} from './schedule.policy';

export type ScheduleDependencies = {
  rooms: ScheduleRooms;
  versions: ScheduleVersions;
  pricing: SchedulePricing;
  audit: Pick<AuditLogsService, 'record'>;
};
type CreateDraft = Pick<Showtime, 'roomId' | 'movieVersionId' | 'startAt' | 'salesOpenAt'> & {
  prerollMinutes?: number;
};
export type Operator = { auth: AuthContext; actor: AuditContext };

export class ShowtimesService {
  constructor(
    private readonly db: Db,
    private readonly repo: ShowtimesRepository,
    private readonly deps: ScheduleDependencies,
  ) {}

  prices(id: string, auth?: AuthContext) {
    return this.db.transaction(
      async (trx) => {
        const show = await this.repo.findById(id, trx);
        const hidden = () => new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');
        if (
          !show ||
          (auth ? !inCinemaScope(auth, show.cinemaId) : !isPublicShowtime(show, new Date()))
        )
          throw hidden();
        const versions = await this.deps.versions.findVersions(trx, [show.movieVersionId]);
        const version = versions.get(show.movieVersionId);
        if (!version || (!auth && (!version.published || !version.active))) throw hidden();
        const layouts = await this.deps.rooms.seatTypesByLayout(trx, [show.layoutId], !auth);
        const seats = layouts.get(show.layoutId);
        if (!seats?.length) throw hidden();
        const { cinemaId, showDate } = show;
        const { dimension, experience } = version;
        return this.deps.pricing.quote(trx, { cinemaId, showDate, dimension, experience }, seats);
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }

  async lockScoped(trx: Knex.Transaction, id: string, auth: AuthContext) {
    const show = await this.repo.lockById(trx, id, scopeToCinema(auth));
    if (!show) throw new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');
    return show;
  }

  async resolveSchedule(
    trx: Knex.Transaction,
    { roomId, movieVersionId }: Pick<Showtime, 'roomId' | 'movieVersionId'>,
    auth: AuthContext,
  ) {
    const rooms = await this.deps.rooms.lockRooms(trx, [roomId], scopeToCinema(auth));
    const room = rooms.get(roomId);
    if (!room) throw new ShowtimeException('SHOWTIME.ROOM_NOT_FOUND', 'Room not found');
    const versions = await this.deps.versions.lockVersions(trx, [movieVersionId]);
    return requireSchedule(room, versions.get(movieVersionId));
  }

  create(input: CreateDraft, { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      const { cinemaId, layoutId, movieId, durationMinutes } = await this.resolveSchedule(
        trx,
        input,
        auth,
      );
      const times = scheduleTimes(input.startAt, durationMinutes, new Date(), input.prerollMinutes);
      const show = await this.repo.create(trx, {
        ...times,
        roomId: input.roomId,
        movieVersionId: input.movieVersionId,
        cinemaId,
        layoutId,
        movieId,
        durationMinutes,
        salesOpenAt: checkSalesOpenAt(input.salesOpenAt, input.startAt),
      });
      await this.audit(trx, actor, 'showtime.create', {}, show);
      return show;
    });
  }

  publish(id: string, { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      // Read the keys first, then lock parents before the screening. A draft edit
      // may have changed the keys while we waited, so verify them under lock.
      const initial = await this.repo.findById(id, trx);
      if (!initial || !inCinemaScope(auth, initial.cinemaId))
        throw new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');
      if (initial.status !== 'draft')
        throw new ShowtimeException('SHOWTIME.INVALID_STATUS', 'Only drafts can be published');
      const { layoutId, seatTypes, dimension, experience } = await this.resolveSchedule(
        trx,
        initial,
        auth,
      );
      const show = await this.lockScoped(trx, id, auth);
      if (
        show.status !== 'draft' ||
        initial.roomId !== show.roomId ||
        initial.movieVersionId !== show.movieVersionId
      )
        throw new ShowtimeException(
          'SHOWTIME.INVALID_STATUS',
          'The draft changed. Reload it before publishing',
        );
      assertFuture(show.startAt, new Date());
      const { cinemaId, showDate } = show;
      if (
        !(await this.deps.pricing.covers(
          trx,
          { cinemaId, showDate, dimension, experience },
          seatTypes,
        ))
      )
        throw new ShowtimeException(
          'SHOWTIME.MISSING_PRICE',
          'Every active seat type needs a price for the business date',
        );
      const now = new Date();
      assertFuture(show.startAt, now);
      const published = await this.repo.publish(
        trx,
        id,
        layoutId,
        show.salesOpenAt ?? defaultSalesOpenAt(showDate),
        now,
      );
      await this.audit(trx, actor, 'showtime.publish', show, published);
      return published;
    });
  }

  changeSalesWindow(id: string, open: Date | null, { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      const show = await this.lockScoped(trx, id, auth);
      const now = new Date();
      const next = changeSalesOpenAt(show, open, now);
      if (next?.getTime() === show.salesOpenAt?.getTime()) return show;
      const updated = await this.repo.changeSalesWindow(trx, id, next, now);
      await this.audit(trx, actor, 'showtime.update', show, updated);
      return updated;
    });
  }

  private audit(
    trx: Knex.Transaction,
    actor: AuditContext,
    action: 'showtime.create' | 'showtime.publish' | 'showtime.update',
    before: Partial<Showtime>,
    after: Showtime,
  ) {
    return this.deps.audit.record(trx, {
      ...actor,
      action,
      cinemaId: after.cinemaId,
      targetType: 'showtime',
      targetId: after.id,
      changes: diffChanges<Partial<Showtime>>(before, after, [
        'status',
        'roomId',
        'layoutId',
        'movieId',
        'movieVersionId',
        'startAt',
        'durationMinutes',
        'prerollMinutes',
        'endAt',
        'blockedUntil',
        'salesOpenAt',
        'salesCloseAt',
        'publishedAt',
      ]),
    });
  }
}
