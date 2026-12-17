import type { Db } from '@repo/backend/database';
import type { Page } from '@repo/contracts';
import type { Knex } from 'knex';
import { inCinemaScope, type AuthContext } from '@/common/auth';
import { fromConstraint, type ConstraintErrors } from '@/common/errors';
import type { AuditContext, AuditLogsService } from '@/modules/audit-logs';
import { LayoutException, type LayoutErrorCode } from '../layout.errors';
import type { CinemasRepository } from '../model/cinemas.repository';
import type {
  DraftExpectation,
  DraftInput,
  Layout,
  LayoutSummary,
  ListLayoutsParams,
  RoomLayout,
} from '../model/layout.model';
import { LayoutRepository } from '../model/layout.repository';
import type { RoomsRepository } from '../model/rooms.repository';
import type { SeatTypesRepository } from '../model/seat-types.repository';
import { labelSeats } from './layout.policy';

const CONSTRAINT_ERRORS = {
  '23505': {
    room_layouts_draft_idx: [
      'LAYOUT.DRAFT_EXISTS',
      'Room already has a layout draft. Delete or edit it before copying.',
    ],
  },
} as const satisfies ConstraintErrors<LayoutErrorCode>;

function assertCurrentDraft(draft: RoomLayout | undefined, expected: DraftExpectation) {
  if (
    (draft?.id ?? null) !== expected.expectedDraftId ||
    (draft?.updatedAt.toISOString() ?? null) !== expected.expectedUpdatedAt
  ) {
    throw new LayoutException('LAYOUT.CHANGED', 'The draft changed. Reload it before continuing.');
  }
}

export class LayoutService {
  constructor(
    private readonly db: Db,
    private readonly rooms: RoomsRepository,
    private readonly cinemas: CinemasRepository,
    private readonly seatTypes: SeatTypesRepository,
    private readonly audit: Pick<AuditLogsService, 'record'>,
    private readonly layouts: LayoutRepository = new LayoutRepository(db),
  ) {}

  listVersions(
    roomId: string,
    query: Omit<ListLayoutsParams, 'roomId'>,
    auth: AuthContext,
  ): Promise<Page<LayoutSummary>> {
    return this.db.transaction(async (trx) => {
      const room = await this.rooms.lockById(trx, roomId, 'share');
      if (!room || !inCinemaScope(auth, room.cinemaId)) {
        throw new LayoutException('LAYOUT.ROOM_NOT_FOUND', 'Room not found');
      }
      return this.layouts.with(trx).listPage({ ...query, roomId });
    });
  }

  getVersion(layoutId: string, auth: AuthContext): Promise<Layout> {
    return this.db.transaction(async (trx) => {
      const repo = this.layouts.with(trx);
      const header = await repo.findHeaderById(layoutId);
      if (!header) throw new LayoutException('LAYOUT.NOT_FOUND', 'Room layout not found');
      const room = await this.rooms.lockById(trx, header.roomId, 'share');
      if (!room || !inCinemaScope(auth, room.cinemaId)) {
        throw new LayoutException('LAYOUT.NOT_FOUND', 'Room layout not found');
      }
      const layout = await repo.findById(header.roomId, layoutId);
      if (!layout) throw new LayoutException('LAYOUT.NOT_FOUND', 'Room layout not found');
      return layout;
    });
  }

  readDraft(roomId: string) {
    return this.db.transaction(async (trx) => {
      const room = await this.rooms.lockById(trx, roomId, 'share');
      if (!room) throw new LayoutException('LAYOUT.ROOM_NOT_FOUND', 'Room not found');
      const repo = this.layouts.with(trx);
      const draft = await repo.find(roomId, 'draft');
      return draft ? repo.detail(draft) : null;
    });
  }

  async lockRoom(trx: Knex.Transaction, roomId: string) {
    const initial = await this.rooms.findById(roomId, trx);
    if (!initial) throw new LayoutException('LAYOUT.ROOM_NOT_FOUND', 'Room not found');
    const cinema = await this.cinemas.lockById(trx, initial.cinemaId, 'share');
    const room = await this.rooms.lockById(trx, roomId, 'update');
    if (!room) throw new LayoutException('LAYOUT.ROOM_NOT_FOUND', 'Room not found');
    if (
      !cinema ||
      cinema.id !== room.cinemaId ||
      cinema.status === 'closed' ||
      room.status === 'closed'
    )
      throw new LayoutException('LAYOUT.CLOSED', 'Cinema or room is closed');
    return room;
  }

  save(roomId: string, input: DraftInput & DraftExpectation, actor: AuditContext) {
    return this.db.transaction(async (trx) => {
      const room = await this.lockRoom(trx, roomId);
      return this.saveLocked(trx, roomId, room.cinemaId, input, actor);
    });
  }

  async saveLocked(
    trx: Knex.Transaction,
    roomId: string,
    cinemaId: string,
    input: DraftInput & DraftExpectation,
    actor: AuditContext,
  ) {
    const repo = this.layouts.with(trx);
    const draft = await repo.find(roomId, 'draft');
    assertCurrentDraft(draft, input);
    const widths = await this.seatTypes.lockWidths(
      trx,
      input.seats.map((s) => s.seatTypeCode),
    );
    const seats = labelSeats(input, widths);
    const previousCount = draft ? await repo.countSeats(draft.id) : null;
    const saved = await repo.save(roomId, input, seats, draft);
    await this.audit.record(trx, {
      ...actor,
      cinemaId,
      action: draft ? 'room_layout.update' : 'room_layout.create',
      targetType: 'room_layout',
      targetId: saved.id,
      changes: {
        seatCount: [previousCount, saved.seats.length],
        gridRows: [draft?.gridRows ?? null, saved.gridRows],
        gridCols: [draft?.gridCols ?? null, saved.gridCols],
      },
    });
    return saved;
  }

  publish(roomId: string, expected: DraftExpectation, actor: AuditContext) {
    return this.db.transaction(async (trx) => {
      const { cinemaId } = await this.lockRoom(trx, roomId);
      const repo = this.layouts.with(trx);
      const draft = await repo.find(roomId, 'draft');
      if (!draft) throw new LayoutException('LAYOUT.DRAFT_NOT_FOUND', 'Layout draft not found');
      assertCurrentDraft(draft, expected);
      const layout = await repo.detail(draft);
      if (!layout.seats.some((s) => s.status === 'active'))
        throw new LayoutException('LAYOUT.EMPTY', 'At least one usable seat is required');
      labelSeats(
        layout,
        await this.seatTypes.lockWidths(
          trx,
          layout.seats.map((s) => s.seatTypeCode),
        ),
      );
      const { layout: result, previousId } = await repo.publish(draft);
      await this.audit.record(trx, {
        ...actor,
        cinemaId,
        action: 'room_layout.publish',
        targetType: 'room_layout',
        targetId: draft.id,
        changes: { publishedLayoutId: [previousId, draft.id] },
      });
      return result;
    });
  }

  copyDraft(roomId: string, sourceLayoutId: string, actor: AuditContext): Promise<Layout> {
    return this.write(async (trx) => {
      const room = await this.lockRoom(trx, roomId);
      const repo = this.layouts.with(trx);
      const existing = await repo.find(roomId, 'draft');
      if (existing) {
        throw new LayoutException(
          'LAYOUT.DRAFT_EXISTS',
          'Room already has a layout draft. Delete or edit it before copying.',
        );
      }
      const source = await repo.findById(roomId, sourceLayoutId);
      if (!source) {
        throw new LayoutException(
          'LAYOUT.NOT_FOUND',
          'Source layout not found in this room',
          'sourceLayoutId',
        );
      }
      return this.saveLocked(
        trx,
        roomId,
        room.cinemaId,
        {
          expectedDraftId: null,
          expectedUpdatedAt: null,
          gridRows: source.gridRows,
          gridCols: source.gridCols,
          seats: source.seats.map(({ x, y, seatTypeCode }) => ({ x, y, seatTypeCode })),
        },
        actor,
      );
    });
  }

  deleteDraft(roomId: string, expected: DraftExpectation, actor: AuditContext): Promise<void> {
    return this.write(async (trx) => {
      const { cinemaId } = await this.lockRoom(trx, roomId);
      const repo = this.layouts.with(trx);
      const draft = await repo.find(roomId, 'draft');
      if (!draft) throw new LayoutException('LAYOUT.DRAFT_NOT_FOUND', 'Layout draft not found');
      assertCurrentDraft(draft, expected);
      const deletedSeats = await repo.deleteDraft(draft);
      await this.audit.record(trx, {
        ...actor,
        cinemaId,
        action: 'room_layout.delete',
        targetType: 'room_layout',
        targetId: draft.id,
        changes: {
          version: [draft.version, null],
          seatCount: [deletedSeats, null],
          gridRows: [draft.gridRows, null],
          gridCols: [draft.gridCols, null],
        },
      });
    });
  }

  private async write<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(work);
    } catch (err) {
      throw fromConstraint(err, CONSTRAINT_ERRORS, LayoutException) ?? err;
    }
  }
}
