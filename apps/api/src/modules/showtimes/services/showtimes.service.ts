import { databaseNow, type DatabaseClock } from '@/db/clock';
import { inCinemaScope, scopeToCinema, type AuthContext } from '@/common/auth';
import { constraintTransaction } from '@/common/errors';
import {
  diffChanges,
  type AuditContext,
  type AuditWriter,
  type Operator,
} from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { ListShowtimesParams, Showtime } from '../model/showtimes.model';
import type { ShowtimeDraft, ShowtimesRepository } from '../model/showtimes.repository';
import { ShowtimeException } from '../showtimes.errors';
import {
  assertFuture,
  changeSalesOpenAt,
  checkSalesOpenAt,
  defaultSalesOpenAt,
  requireSchedule,
  scheduleTimes,
} from './schedule.policy';
import type {
  SchedulePricing,
  ScheduleRooms,
  ScheduleVersions,
  ShowtimeLabels,
} from './schedule.ports';
import { readShowtimeLabels, requiredLabel } from './showtime-labels';

export type ScheduleDependencies = {
  rooms: ScheduleRooms;
  versions: ScheduleVersions;
  pricing: SchedulePricing;
  labels: ShowtimeLabels;
  audit: AuditWriter;
};
type CreateDraft = Pick<Showtime, 'roomId' | 'movieVersionId' | 'startAt' | 'salesOpenAt'> & {
  prerollMinutes?: number;
};
/** Fields a draft edit may send; the rest is derived again from the room and version. */
export type DraftChanges = Partial<
  Pick<Showtime, 'roomId' | 'movieVersionId' | 'startAt' | 'prerollMinutes' | 'salesOpenAt'>
>;

type ScheduleChange =
  | { action: 'showtime.create'; after: Showtime }
  | { action: 'showtime.delete'; before: Showtime }
  | { action: 'showtime.publish' | 'showtime.update'; before: Showtime; after: Showtime };

const writeDraft = constraintTransaction(
  {
    '23505': {
      showtimes_cinema_version_start_key: [
        'SHOWTIME.DUPLICATE_START',
        'Movie version already starts at this cinema at this time',
        'startAt',
      ],
    },
    '23P01': {
      showtimes_room_overlap: [
        'SHOWTIME.SCHEDULE_CONFLICT',
        'Room is occupied during this time',
        'startAt',
      ],
    },
  },
  ShowtimeException,
);

export class ShowtimesService {
  constructor(
    private readonly db: Db,
    private readonly repo: ShowtimesRepository,
    private readonly deps: ScheduleDependencies,
    private readonly clock: DatabaseClock = databaseNow,
  ) {}

  /** One snapshot for the page and its labels; a manager sees only their cinema. */
  async list(query: ListShowtimesParams, auth: AuthContext) {
    const scope = scopeToCinema(auth);
    const result = await this.db.transaction(
      async (trx) => {
        const repo = this.repo.with(trx);
        const page = await repo.list(query, scope);
        return { ...page, items: await this.withLabels(trx, page.items) };
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
    return { page: result, now: await this.clock(this.db) };
  }

  /** Another cinema's screening is the same 404 as a missing one. */
  async get(id: string, auth: AuthContext) {
    const result = await this.db.transaction(
      async (trx) => {
        const repo = this.repo.with(trx);
        const show = await repo.findById(id);
        if (!show || !inCinemaScope(auth, show.cinemaId)) throw notFound();
        const [item] = await this.withLabels(trx, [show]);
        return item!;
      },
      { isolationLevel: 'repeatable read', readOnly: true },
    );
    return { item: result, now: await this.clock(this.db) };
  }

  private async lockScoped(
    repo: ShowtimesRepository<Knex.Transaction>,
    id: string,
    auth: AuthContext,
  ) {
    const show = await repo.lockById(id, scopeToCinema(auth));
    if (!show) throw notFound();
    return show;
  }

  private async resolveSchedule(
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

  private async checkDraft(
    repo: ShowtimesRepository<Knex.Transaction>,
    draft: ShowtimeDraft,
    id?: string,
  ) {
    const rooms = await repo.conflicts(draft, id);
    assertFuture(draft.startAt, await repo.now());
    if (rooms.includes(draft.roomId))
      throw new ShowtimeException(
        'SHOWTIME.SCHEDULE_CONFLICT',
        'Room is occupied during this time',
        'startAt',
      );
    if (rooms.length)
      throw new ShowtimeException(
        'SHOWTIME.DUPLICATE_START',
        'Movie version already starts at this cinema at this time',
        'startAt',
      );
  }

  async create(input: CreateDraft, { auth, actor }: Operator) {
    const result = await writeDraft(this.db, async (trx) => {
      const repo = this.repo.with(trx);
      const { cinemaId, layoutId, movieId, durationMinutes } = await this.resolveSchedule(
        trx,
        input,
        auth,
      );
      const times = scheduleTimes(
        input.startAt,
        durationMinutes,
        await this.clock(trx),
        input.prerollMinutes,
      );
      const draft = {
        ...times,
        roomId: input.roomId,
        movieVersionId: input.movieVersionId,
        cinemaId,
        layoutId,
        movieId,
        durationMinutes,
        salesOpenAt: checkSalesOpenAt(input.salesOpenAt, input.startAt),
      };
      await this.checkDraft(repo, draft);
      const show = await repo.create(draft);
      await this.audit(trx, actor, { action: 'showtime.create', after: show });
      return show;
    });
    return { show: result, now: await this.clock(this.db) };
  }

  async publish(id: string, { auth, actor }: Operator) {
    const result = await this.db.transaction(async (trx) => {
      const repo = this.repo.with(trx);
      // Read the keys first, then lock parents before the screening. A draft edit
      // may have changed the keys while we waited, so verify them under lock.
      const initial = await repo.findById(id);
      if (!initial || !inCinemaScope(auth, initial.cinemaId)) throw notFound();
      if (initial.status !== 'draft')
        throw new ShowtimeException('SHOWTIME.INVALID_STATUS', 'Only drafts can be published');
      const { layoutId, dimension, experience } = await this.resolveSchedule(trx, initial, auth);
      const show = await this.lockScoped(repo, id, auth);
      if (
        show.status !== 'draft' ||
        initial.roomId !== show.roomId ||
        initial.movieVersionId !== show.movieVersionId
      )
        throw new ShowtimeException(
          'SHOWTIME.INVALID_STATUS',
          'The draft changed. Reload it before publishing',
        );
      assertFuture(show.startAt, await this.clock(trx));
      const { cinemaId, showDate } = show;
      const covered = await this.deps.pricing.covers(
        trx,
        { cinemaId, showDate, dimension, experience },
        // Re-read active seat types after acquiring the price-coverage lock so concurrent seat activation is seen.
        async () =>
          (await this.deps.rooms.seatTypesByLayout(trx, [layoutId], false)).get(layoutId) ?? [],
      );
      if (!covered)
        throw new ShowtimeException(
          'SHOWTIME.MISSING_PRICE',
          'Every active seat type needs a price for the business date',
        );
      const now = await this.clock(trx);
      assertFuture(show.startAt, now);
      const published = await repo.publish(
        id,
        layoutId,
        show.salesOpenAt ?? defaultSalesOpenAt(showDate),
      );
      if (!published)
        throw new ShowtimeException(
          'SHOWTIME.INVALID_TIME',
          'Screening has already started',
          'startAt',
        );
      await this.audit(trx, actor, { action: 'showtime.publish', before: show, after: published });
      return published;
    });
    return { show: result, now: await this.clock(this.db) };
  }

  async changeSalesWindow(id: string, open: Date | null, { auth, actor }: Operator) {
    const result = await this.db.transaction(async (trx) => {
      const repo = this.repo.with(trx);
      const show = await this.lockScoped(repo, id, auth);
      const now = await this.clock(trx);
      const next = changeSalesOpenAt(show, open, now);
      if (next?.getTime() === show.salesOpenAt?.getTime()) return show;
      const updated = await repo.changeSalesWindow(id, next);
      if (!updated)
        throw new ShowtimeException('SHOWTIME.SALES_LOCKED', 'Sales have already opened');
      await this.audit(trx, actor, { action: 'showtime.update', before: show, after: updated });
      return updated;
    });
    return { show: result, now: await this.clock(this.db) };
  }

  /**
   * Edits a draft with the same rules as scheduling it: lock the room and version first, then the
   * screening, and derive every time from the current movie duration. Published screenings are
   * cancelled instead (#111).
   */
  async updateDraft(id: string, changes: DraftChanges, { auth, actor }: Operator) {
    const result = await writeDraft(this.db, async (trx) => {
      const repo = this.repo.with(trx);
      const initial = await repo.findById(id);
      if (!initial || !inCinemaScope(auth, initial.cinemaId)) throw notFound();
      if (initial.status !== 'draft') throw notDraft();
      const roomId = changes.roomId ?? initial.roomId;
      const movieVersionId = changes.movieVersionId ?? initial.movieVersionId;
      const { cinemaId, layoutId, movieId, durationMinutes } = await this.resolveSchedule(
        trx,
        { roomId, movieVersionId },
        auth,
      );
      const show = await this.lockScoped(repo, id, auth);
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
        await this.clock(trx),
        changes.prerollMinutes ?? show.prerollMinutes,
      );
      const salesOpenAt =
        changes.salesOpenAt === undefined ? show.salesOpenAt : changes.salesOpenAt;
      const draft = {
        ...times,
        roomId,
        movieVersionId,
        cinemaId,
        layoutId,
        movieId,
        durationMinutes,
        salesOpenAt: checkSalesOpenAt(salesOpenAt, startAt),
      };
      await this.checkDraft(repo, draft, id);
      const updated = await repo.updateDraft(id, draft);
      await this.audit(trx, actor, { action: 'showtime.update', before: show, after: updated });
      return updated;
    });
    return { show: result, now: await this.clock(this.db) };
  }

  /** Only drafts; nothing can reference a screening before it is published. */
  deleteDraft(id: string, { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      const repo = this.repo.with(trx);
      const show = await this.lockScoped(repo, id, auth);
      if (show.status !== 'draft') throw notDraft();
      await repo.deleteDraft(id);
      await this.audit(trx, actor, { action: 'showtime.delete', before: show });
    });
  }

  private async withLabels(trx: Knex.Transaction, shows: Showtime[]) {
    if (!shows.length) return [];
    const { labels } = this.deps;
    const { venues, films } = await readShowtimeLabels(trx, shows, labels);
    const layouts = await labels.layoutVersions(trx, [
      ...new Set(shows.map((show) => show.layoutId)),
    ]);
    return shows.map((show) => ({
      show,
      venue: requiredLabel(venues, show.roomId, 'room', show.id),
      film: requiredLabel(films, show.movieVersionId, 'version', show.id),
      layoutVersion: requiredLabel(layouts, show.layoutId, 'layout', show.id),
    }));
  }

  private audit(trx: Knex.Transaction, actor: AuditContext, change: ScheduleChange) {
    const target = change.action === 'showtime.delete' ? change.before : change.after;
    const before = 'before' in change ? change.before : {};
    const after = 'after' in change ? change.after : {};
    return this.deps.audit.record(trx, {
      ...actor,
      action: change.action,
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
