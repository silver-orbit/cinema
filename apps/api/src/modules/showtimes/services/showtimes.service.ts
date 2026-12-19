import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import { inCinemaScope, scopeToCinema, type AuthContext } from '@/common/auth';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import type { ListShowtimesParams, Showtime } from '../model/showtimes.model';
import type { ShowtimesRepository } from '../model/showtimes.repository';
import { ShowtimeException } from '../showtimes.errors';
import type { ShowtimeLabels } from './admin-ports';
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
  labels: ShowtimeLabels;
  audit: Pick<AuditLogsService, 'record'>;
};
type CreateDraft = Pick<Showtime, 'roomId' | 'movieVersionId' | 'startAt' | 'salesOpenAt'> & {
  prerollMinutes?: number;
};
/** Fields a draft edit may send; the rest is derived again from the room and version. */
export type DraftChanges = Partial<
  Pick<Showtime, 'roomId' | 'movieVersionId' | 'startAt' | 'prerollMinutes' | 'salesOpenAt'>
>;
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

  /** One snapshot for the page and its labels; a manager sees only their cinema. */
  list(query: ListShowtimesParams, auth: AuthContext) {
    const scope = scopeToCinema(auth);
    return this.db.transaction(
      async (trx) => {
        const page = await this.repo.list(query, scope, trx);
        return { ...page, items: await this.withLabels(trx, page.items) };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
  }

  /** Another cinema's screening is the same 404 as a missing one. */
  get(id: string, auth: AuthContext) {
    return this.db.transaction(
      async (trx) => {
        const show = await this.repo.findById(id, trx);
        if (!show || !inCinemaScope(auth, show.cinemaId)) throw notFound();
        const [item] = await this.withLabels(trx, [show]);
        return item!;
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
      const { layoutId, dimension, experience } = await this.resolveSchedule(trx, initial, auth);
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
          // Re-read active seat types after acquiring the price-coverage lock so concurrent seat activation is seen.
          async () =>
            (await this.deps.rooms.seatTypesByLayout(trx, [layoutId], false)).get(layoutId) ?? [],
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

  /**
   * Edits a draft with the same rules as scheduling it: lock the room and version first, then the
   * screening, and derive every time from the current movie duration. Published screenings are
   * cancelled instead (#111).
   */
  updateDraft(id: string, changes: DraftChanges, { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      const initial = await this.repo.findById(id, trx);
      if (!initial || !inCinemaScope(auth, initial.cinemaId)) throw notFound();
      if (initial.status !== 'draft') throw notDraft();
      const roomId = changes.roomId ?? initial.roomId;
      const movieVersionId = changes.movieVersionId ?? initial.movieVersionId;
      const { cinemaId, layoutId, movieId, durationMinutes } = await this.resolveSchedule(
        trx,
        { roomId, movieVersionId },
        auth,
      );
      const show = await this.lockScoped(trx, id, auth);
      if (show.status !== 'draft') throw notDraft();
      if (show.roomId !== initial.roomId || show.movieVersionId !== initial.movieVersionId)
        throw new ShowtimeException(
          'SHOWTIME.INVALID_STATUS',
          'The draft changed. Reload it before editing',
        );
      const startAt = changes.startAt ?? show.startAt;
      const times = scheduleTimes(
        startAt,
        durationMinutes,
        new Date(),
        changes.prerollMinutes ?? show.prerollMinutes,
      );
      const salesOpenAt =
        changes.salesOpenAt === undefined ? show.salesOpenAt : changes.salesOpenAt;
      const updated = await this.repo.updateDraft(trx, id, {
        ...times,
        roomId,
        movieVersionId,
        cinemaId,
        layoutId,
        movieId,
        durationMinutes,
        salesOpenAt: checkSalesOpenAt(salesOpenAt, startAt),
      });
      await this.audit(trx, actor, 'showtime.update', show, updated);
      return updated;
    });
  }

  /** Only drafts; nothing can reference a screening before it is published. */
  deleteDraft(id: string, { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      const show = await this.lockScoped(trx, id, auth);
      if (show.status !== 'draft') throw notDraft();
      await this.repo.deleteDraft(trx, id);
      await this.audit(trx, actor, 'showtime.delete', show, {});
    });
  }

  private async withLabels(trx: Knex.Transaction, shows: Showtime[]) {
    const ids = (pick: (show: Showtime) => string) => [...new Set(shows.map(pick))];
    if (!shows.length) return [];
    const venues = await this.deps.labels.venues(
      trx,
      ids((s) => s.roomId),
    );
    const films = await this.deps.labels.films(
      trx,
      ids((s) => s.movieVersionId),
    );
    const layouts = await this.deps.labels.layoutVersions(
      trx,
      ids((s) => s.layoutId),
    );
    return shows.map((show) => ({
      show,
      venue: venues.get(show.roomId)!,
      film: films.get(show.movieVersionId)!,
      layoutVersion: layouts.get(show.layoutId)!,
    }));
  }

  private audit(
    trx: Knex.Transaction,
    actor: AuditContext,
    action: 'showtime.create' | 'showtime.publish' | 'showtime.update' | 'showtime.delete',
    before: Partial<Showtime>,
    after: Partial<Showtime>,
  ) {
    // A deleted draft has no after state, so it is identified by its last one.
    const target = (after.id ? after : before) as Showtime;
    return this.deps.audit.record(trx, {
      ...actor,
      action,
      cinemaId: target.cinemaId,
      targetType: 'showtime',
      targetId: target.id,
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

function notFound() {
  return new ShowtimeException('SHOWTIME.NOT_FOUND', 'Screening not found');
}

function notDraft() {
  return new ShowtimeException(
    'SHOWTIME.INVALID_STATUS',
    'Only drafts can be edited or deleted; cancel a published screening instead',
  );
}
