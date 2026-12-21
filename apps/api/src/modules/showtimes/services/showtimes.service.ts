import { randomUUID } from 'node:crypto';
import { databaseNow, type DatabaseClock } from '@/db/clock';
import { inCinemaScope, scopeToCinema, type AuthContext } from '@/common/auth';
import { constraintTransaction } from '@/common/errors';
import {
  diffChanges,
  type AuditContext,
  type BatchAuditWriter,
  type NewAuditLog,
  type Operator,
} from '@/modules/audit-logs';
import type { Db } from '@repo/backend/database';
import type { Knex } from 'knex';
import type { ListShowtimesParams, Showtime } from '../model/showtimes.model';
import type { ShowtimeDraft, ShowtimesRepository } from '../model/showtimes.repository';
import {
  ShowtimeException,
  ScreeningFailures,
  orderedRows,
  singleScreening,
} from '../showtimes.errors';
import {
  assertFuture,
  changeSalesOpenAt,
  checkSalesOpenAt,
  defaultSalesOpenAt,
  requireSchedule,
  scheduleTimes,
  scheduleConflicts,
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
  audit: BatchAuditWriter;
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

const draftWriter = (field: string) =>
  constraintTransaction(
    {
      '23505': {
        showtimes_cinema_version_start_key: [
          'SHOWTIME.DUPLICATE_START',
          'Movie version already starts at this cinema at this time',
          field,
        ],
      },
      '23P01': {
        showtimes_room_overlap: [
          'SHOWTIME.SCHEDULE_CONFLICT',
          'Room is occupied during this time',
          field,
        ],
      },
    },
    ShowtimeException,
  );

const writeDraft = draftWriter('startAt');
const writeBatch = draftWriter('items');
const writeOneItem = draftWriter('items.0.startAt');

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
    const { rooms, versions } = await this.resources(trx, [{ roomId, movieVersionId }], auth);
    const room = rooms.get(roomId);
    if (!room) throw new ShowtimeException('SHOWTIME.ROOM_NOT_FOUND', 'Room not found');
    return requireSchedule(room, versions.get(movieVersionId));
  }

  private async checkDraft(
    repo: ShowtimesRepository<Knex.Transaction>,
    draft: ShowtimeDraft,
    id?: string,
  ) {
    const saved = await repo.conflicts([draft], id);
    assertFuture(draft.startAt, await repo.now());
    const error = scheduleConflicts([draft], saved).get(0);
    if (error) throw error;
  }

  async create(input: CreateDraft, operator: Operator) {
    const show = await singleScreening(this.createMany([input], operator));
    return { show, now: await this.clock(this.db) };
  }

  createMany(inputs: CreateDraft[], { auth, actor }: Operator) {
    // A constraint failure identifies the statement, not the offending row.
    const write = inputs.length === 1 ? writeOneItem : writeBatch;
    return write(this.db, async (trx) => {
      const repo = this.repo.with(trx);
      const failures = new ScreeningFailures();
      const { rooms, versions } = await this.resources(trx, inputs, auth);
      const now = await this.clock(trx);
      const valid = inputs.flatMap((input, index) => {
        try {
          const { roomId, movieVersionId, startAt, prerollMinutes } = input;
          const room = rooms.get(roomId);
          if (!room) throw new ShowtimeException('SHOWTIME.ROOM_NOT_FOUND', 'Room not found');
          const { cinemaId, layoutId, movieId, durationMinutes } = requireSchedule(
            room,
            versions.get(movieVersionId),
          );
          const draft = {
            id: randomUUID(),
            roomId,
            movieVersionId,
            cinemaId,
            layoutId,
            movieId,
            durationMinutes,
            ...scheduleTimes(startAt, durationMinutes, now, prerollMinutes),
            salesOpenAt: checkSalesOpenAt(input.salesOpenAt, startAt),
          };
          return [{ index, draft }];
        } catch (error) {
          failures.add(index, error);
          return [];
        }
      });
      const drafts = valid.map((v) => v.draft);
      if (drafts.length) {
        const conflicts = scheduleConflicts(drafts, await repo.conflicts(drafts));
        const lockedNow = await repo.now();
        valid.forEach(({ draft, index }, i) => {
          try {
            assertFuture(draft.startAt, lockedNow);
            if (conflicts.has(i)) failures.add(index, conflicts.get(i));
          } catch (error) {
            failures.add(index, error);
          }
        });
      }
      failures.check();
      const shows = orderedRows(
        drafts.map((d) => d.id),
        await repo.createMany(drafts),
        failures,
        lateStart(),
      );
      await this.deps.audit.recordMany(
        trx,
        shows.map((after) => this.auditLog(actor, { action: 'showtime.create', after })),
      );
      return shows;
    });
  }

  private async resources(
    trx: Knex.Transaction,
    inputs: Pick<Showtime, 'roomId' | 'movieVersionId'>[],
    auth: AuthContext,
  ) {
    const rooms = await this.deps.rooms.lockRooms(
      trx,
      [...new Set(inputs.map((i) => i.roomId))],
      scopeToCinema(auth),
    );
    const versions = await this.deps.versions.lockVersions(trx, [
      ...new Set(inputs.filter((i) => rooms.has(i.roomId)).map((i) => i.movieVersionId)),
    ]);
    return { rooms, versions };
  }

  async publish(id: string, operator: Operator) {
    const show = await singleScreening(this.publishMany([id], operator));
    return { show, now: await this.clock(this.db) };
  }

  publishMany(ids: string[], { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      const repo = this.repo.with(trx);
      const scope = scopeToCinema(auth);
      const failures = new ScreeningFailures(ids);
      const initial = await repo.byIds(ids, scope);
      failures.requireIds(initial);
      const { rooms, versions } = await this.resources(
        trx,
        [...initial.values()].filter((s) => s.status === 'draft'),
        auth,
      );
      const locked = await repo.byIds(ids, scope, true);
      failures.requireIds(locked);
      const now = await this.clock(trx);
      const valid = ids.flatMap((id, index) => {
        try {
          const before = initial.get(id)!;
          const show = locked.get(id)!;
          if (before.status !== 'draft')
            throw new ShowtimeException('SHOWTIME.INVALID_STATUS', 'Only drafts can be published');
          if (
            show.status !== 'draft' ||
            before.roomId !== show.roomId ||
            before.movieVersionId !== show.movieVersionId ||
            before.startAt.getTime() !== show.startAt.getTime() ||
            before.prerollMinutes !== show.prerollMinutes ||
            before.salesOpenAt?.getTime() !== show.salesOpenAt?.getTime()
          )
            throw new ShowtimeException(
              'SHOWTIME.INVALID_STATUS',
              'The draft changed. Reload it before publishing',
            );
          const room = rooms.get(show.roomId);
          if (!room) throw new ShowtimeException('SHOWTIME.ROOM_NOT_FOUND', 'Room not found');
          const { layoutId, dimension, experience } = requireSchedule(
            room,
            versions.get(show.movieVersionId),
          );
          assertFuture(show.startAt, now);
          const { cinemaId, showDate } = show;
          return [
            {
              index,
              id,
              layoutId,
              dimension,
              experience,
              cinemaId,
              showDate,
              salesOpenAt: show.salesOpenAt ?? defaultSalesOpenAt(showDate),
            },
          ];
        } catch (error) {
          failures.add(index, error);
          return [];
        }
      });
      if (valid.length) {
        const layouts = [...new Set(valid.map((v) => v.layoutId))];
        const covered = await this.deps.pricing.coversMany(trx, valid, () =>
          this.deps.rooms.seatTypesByLayout(trx, layouts, false),
        );
        const checked = await this.clock(trx);
        for (const { index, id } of valid) {
          if (!covered.has(id))
            failures.add(
              index,
              new ShowtimeException(
                'SHOWTIME.MISSING_PRICE',
                'Every active seat type needs a price for the business date',
              ),
            );
          else if (locked.get(id)!.startAt <= checked) failures.add(index, lateStart());
        }
      }
      failures.check();
      const shows = orderedRows(ids, await repo.publishMany(valid), failures, lateStart());
      await this.deps.audit.recordMany(
        trx,
        shows.map((after) =>
          this.auditLog(actor, {
            action: 'showtime.publish',
            before: locked.get(after.id)!,
            after,
          }),
        ),
      );
      return shows;
    });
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
      await this.deps.audit.recordMany(trx, [
        this.auditLog(actor, { action: 'showtime.update', before: show, after: updated }),
      ]);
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
      await this.deps.audit.recordMany(trx, [
        this.auditLog(actor, { action: 'showtime.update', before: show, after: updated }),
      ]);
      return updated;
    });
    return { show: result, now: await this.clock(this.db) };
  }

  /** Only drafts; nothing can reference a screening before it is published. */

  async deleteDraft(id: string, operator: Operator) {
    await singleScreening(this.deleteDrafts([id], operator));
  }
  deleteDrafts(ids: string[], { auth, actor }: Operator) {
    return this.db.transaction(async (trx) => {
      const repo = this.repo.with(trx);
      const failures = new ScreeningFailures(ids);
      const locked = await repo.byIds(ids, scopeToCinema(auth), true);
      failures.requireIds(locked);
      ids.forEach((id, i) => {
        if (locked.get(id)!.status !== 'draft') failures.add(i, notDraft());
      });
      failures.check();
      const shows = orderedRows(ids, await repo.deleteDrafts(ids), failures, notDraft());
      await this.deps.audit.recordMany(
        trx,
        shows.map((before) => this.auditLog(actor, { action: 'showtime.delete', before })),
      );
      return shows;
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

  private auditLog(actor: AuditContext, change: ScheduleChange): NewAuditLog {
    const target = change.action === 'showtime.delete' ? change.before : change.after;
    const before = 'before' in change ? change.before : {};
    const after = 'after' in change ? change.after : {};
    return {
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
    };
  }
}
function lateStart() {
  return new ShowtimeException('SHOWTIME.INVALID_TIME', 'Screening has already started', 'startAt');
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
