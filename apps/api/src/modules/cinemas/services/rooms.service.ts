import type { Db } from '@repo/backend/database';
import type { Dimension, Experience, Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { inCinemaScope, type AuthContext } from '@/common/auth';
import { fromConstraint, type ConstraintErrors } from '@/common/errors';
import { diffChanges, type AuditContext, type AuditLogsService } from '@/modules/audit-logs';
import type { CinemasRepository } from '../model/cinemas.repository';
import type { PublishedLayout } from '../model/layout.model';
import {
  normalizeRoomCode,
  ROOM_EDITABLE_FIELDS,
  type ListRoomsParams,
  type NewRoom,
  type Room,
  type RoomChanges,
} from '../model/rooms.model';
import type { RoomsRepository } from '../model/rooms.repository';
import { RoomException, type RoomErrorCode } from '../rooms.errors';
import {
  assertRoomTransition,
  isCapabilityNarrowed,
  requiresRoomShowtimeCheck,
} from './rooms.policy';
import type { RoomShowtimeUsage } from './showtime-usage';

export type RoomDetails = Room & {
  sellable: boolean;
  publishedLayout: PublishedLayout | null;
};

export interface RoomVersionReader {
  findVersions(
    trx: Knex.Transaction,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, { experience: Experience; dimension: Dimension }>>;
}

export interface PublishedLayoutReader {
  findPublishedByRoomIds(
    roomIds: readonly string[],
    db?: Db,
  ): Promise<Map<string, PublishedLayout>>;
}

/** Constraint names from the catalog migrations. */
const CONSTRAINT_ERRORS = {
  '23505': {
    rooms_open_code_idx: ['ROOM.CODE_TAKEN', 'Room code is already in use in this cinema', 'code'],
  },
  '23503': {
    room_layouts_room_id_fkey: ['ROOM.IN_USE', 'Delete the layouts in this room first'],
    showtimes_room_id_cinema_id_fkey: ['ROOM.IN_USE', 'Screenings reference this room'],
  },
} as const satisfies ConstraintErrors<RoomErrorCode>;

export class RoomsService {
  constructor(
    private readonly db: Db,
    private readonly rooms: RoomsRepository,
    private readonly cinemas: CinemasRepository,
    private readonly layouts: PublishedLayoutReader,
    private readonly showtimeUsage: RoomShowtimeUsage,
    private readonly versions: RoomVersionReader,
    private readonly audit: Pick<AuditLogsService, 'record'>,
  ) {}

  async list(
    cinemaId: string,
    query: Omit<ListRoomsParams, 'cinemaId'>,
    auth: AuthContext,
  ): Promise<Page<RoomDetails>> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound();
    const cinema = await this.cinemas.findById(cinemaId);
    if (!cinema) throw notFound();

    const page = await this.rooms.listByCinema({ ...query, cinemaId });
    const layouts = await this.layouts.findPublishedByRoomIds(page.items.map((room) => room.id));
    return {
      ...page,
      items: page.items.map((room) =>
        toRoomDetails(room, cinema.status, layouts.get(room.id) ?? null),
      ),
    };
  }

  async get(id: string, auth: AuthContext): Promise<RoomDetails> {
    const room = await this.rooms.findById(id);
    if (!room || !inCinemaScope(auth, room.cinemaId)) throw notFound();
    const cinema = await this.cinemas.findById(room.cinemaId);
    if (!cinema) throw notFound();

    const publishedLayout = (await this.layouts.findPublishedByRoomIds([id])).get(id) ?? null;
    return toRoomDetails(room, cinema.status, publishedLayout);
  }

  create(
    cinemaId: string,
    input: NewRoom,
    auth: AuthContext,
    actor: AuditContext,
  ): Promise<RoomDetails> {
    if (!inCinemaScope(auth, cinemaId)) throw notFound();

    return this.write(async (trx) => {
      const cinema = await this.cinemas.lockById(trx, cinemaId, 'share');
      if (!cinema) throw notFound();
      if (cinema.status === 'closed') {
        throw new RoomException('ROOM.CLOSED', 'Closed cinemas cannot have new rooms');
      }

      const normalized: NewRoom = { ...input, code: normalizeRoomCode(input.code) };
      const room = await this.rooms.create(trx, cinemaId, normalized);
      await this.audit.record(trx, {
        ...actor,
        cinemaId,
        action: 'room.create',
        targetType: 'room',
        targetId: room.id,
        changes: diffChanges<Partial<Room>>({}, room, [...ROOM_EDITABLE_FIELDS, 'status']),
      });
      return toRoomDetails(room, cinema.status, null);
    });
  }

  update(
    id: string,
    changes: RoomChanges,
    auth: AuthContext,
    actor: AuditContext,
  ): Promise<RoomDetails> {
    return this.write(async (trx) => {
      const initial = await this.rooms.findById(id, trx);
      if (!initial || !inCinemaScope(auth, initial.cinemaId)) throw notFound();

      const cinema = await this.cinemas.lockById(trx, initial.cinemaId, 'share');
      const before = await this.rooms.lockById(trx, id, 'update');
      if (!cinema || !before || cinema.id !== before.cinemaId) throw notFound();

      if (cinema.status === 'closed' || before.status === 'closed') {
        throw new RoomException('ROOM.CLOSED', 'Closed cinemas or rooms cannot be modified');
      }

      const normalized: RoomChanges =
        changes.code !== undefined
          ? { ...changes, code: normalizeRoomCode(changes.code) }
          : changes;

      const statusChanged = normalized.status !== undefined && normalized.status !== before.status;
      if (statusChanged) {
        assertRoomTransition(before.status, normalized.status!);
        if (normalized.status === 'active') {
          const published = (await this.layouts.findPublishedByRoomIds([id], trx)).get(id);
          if (!published) {
            throw new RoomException(
              'ROOM.NO_PUBLISHED_LAYOUT',
              'Publish a room layout before activating this room',
              'status',
            );
          }
          if (published.seatCount <= 0) {
            throw new RoomException(
              'ROOM.EMPTY_LAYOUT',
              'Published room layout must have at least one active seat',
              'status',
            );
          }
        }
      }

      const stopping =
        statusChanged && requiresRoomShowtimeCheck(before.status, normalized.status!);
      if (stopping || isCapabilityNarrowed(before, normalized)) {
        const ids = await this.showtimeUsage.with(trx).scheduledVersionIds(id);
        if (stopping && ids.length) {
          throw new RoomException(
            'ROOM.SCHEDULED',
            'Cancel or finish scheduled screenings before deactivating or closing this room',
            'status',
          );
        }
        if (ids.length) {
          const versions = await this.versions.findVersions(trx, ids);
          const experiences = normalized.experiences ?? before.experiences;
          const supports3D = normalized.supports3D ?? before.supports3D;
          for (const versionId of ids) {
            const version = versions.get(versionId);
            if (
              !version ||
              !experiences.includes(version.experience) ||
              (version.dimension === '3D' && !supports3D)
            ) {
              throw new RoomException(
                'ROOM.SCHEDULED',
                'A running or upcoming screening requires this room format',
              );
            }
          }
        }
      }

      const after = await this.rooms.update(trx, id, normalized);

      const fieldDiff = diffChanges(before, after, ROOM_EDITABLE_FIELDS);
      if (Object.keys(fieldDiff).length) {
        await this.audit.record(trx, {
          ...actor,
          cinemaId: before.cinemaId,
          action: 'room.update',
          targetType: 'room',
          targetId: id,
          changes: fieldDiff,
        });
      }

      if (before.status !== after.status) {
        await this.audit.record(trx, {
          ...actor,
          cinemaId: before.cinemaId,
          action: 'room.status_change',
          targetType: 'room',
          targetId: id,
          changes: { status: [before.status, after.status] },
        });
      }

      const publishedLayout =
        (await this.layouts.findPublishedByRoomIds([id], trx)).get(id) ?? null;
      return toRoomDetails(after, cinema.status, publishedLayout);
    });
  }

  /**
   * Only a draft room with no layouts or screenings can be deleted.
   * Table-level references are enforced by Postgres ON DELETE RESTRICT and mapped to ROOM.IN_USE.
   */
  delete(id: string, auth: AuthContext, actor: AuditContext): Promise<void> {
    return this.write(async (trx) => {
      const initial = await this.rooms.findById(id, trx);
      if (!initial || !inCinemaScope(auth, initial.cinemaId)) throw notFound();

      const cinema = await this.cinemas.lockById(trx, initial.cinemaId, 'share');
      const room = await this.rooms.lockById(trx, id, 'update');
      if (!cinema || !room || cinema.id !== room.cinemaId) throw notFound();

      if (cinema.status === 'closed') {
        throw new RoomException('ROOM.CLOSED', 'Closed cinemas cannot be modified');
      }
      if (room.status !== 'draft') {
        throw new RoomException('ROOM.NOT_DRAFT', 'Only draft rooms can be deleted');
      }
      if ((await this.showtimeUsage.with(trx).byRoomIds([id])).has(id)) {
        throw new RoomException('ROOM.IN_USE', 'Screenings reference this room');
      }

      await this.rooms.delete(trx, id);
      await this.audit.record(trx, {
        ...actor,
        cinemaId: room.cinemaId,
        action: 'room.delete',
        targetType: 'room',
        targetId: id,
        changes: diffChanges<Partial<Room>>(room, {}, ['code', 'name']),
      });
    });
  }

  private async write<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(work);
    } catch (err) {
      throw fromConstraint(err, CONSTRAINT_ERRORS, RoomException) ?? err;
    }
  }
}

function toRoomDetails(
  room: Room,
  cinemaStatus: string,
  publishedLayout: PublishedLayout | null,
): RoomDetails {
  return {
    ...room,
    sellable: cinemaStatus === 'active' && room.status === 'active',
    publishedLayout,
  };
}

function notFound() {
  return new RoomException('ROOM.NOT_FOUND', 'Room not found');
}
