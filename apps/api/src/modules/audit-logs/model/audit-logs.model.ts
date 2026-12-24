import type { AuthContext } from '@/common/auth';
/** A new action also needs a migration: `audit_logs.action` has a CHECK. */
const CATALOG_TARGETS = [
  'cinema',
  'room',
  'seat_type',
  'room_layout',
  'seat',
  'movie',
  'movie_version',
  'showtime',
  'price_list',
  // Historical audit entries keep their original names.
  'combo',
  'cinema_combo',
  'concession',
  'cinema_concession',
  'refund',
  'reconciliation',
] as const;

export const AUDIT_ACTIONS = [
  'cinema.create',
  'cinema.update',
  'cinema.delete',
  'cinema.status_change',
  'room.create',
  'room.update',
  'room.delete',
  'room.status_change',
  'room_layout.create',
  'room_layout.update',
  'room_layout.publish',
  'room_layout.delete',
  'seat.status_change',
  'seat_type.create',
  'seat_type.update',
  'seat_type.delete',
  'movie.create',
  'movie.update',
  'movie.delete',
  'movie.publish',
  'movie.archive',
  'movie_version.create',
  'movie_version.update',
  'movie_version.delete',
  'movie_version.status_change',
  'showtime.create',
  'showtime.update',
  'showtime.publish',
  'showtime.cancel',
  'showtime.delete',
  'price_list.create',
  'price_list.update',
  'price_list.delete',
  'combo.create',
  'combo.update',
  'combo.delete',
  'combo.status_change',
  'cinema_combo.create',
  'cinema_combo.update',
  'cinema_combo.delete',
  'concession.create',
  'concession.update',
  'concession.delete',
  'concession.status_change',
  'cinema_concession.create',
  'cinema_concession.update',
  'cinema_concession.delete',
  'refund.complete',
  'refund.fail',
  // Staff entered the bank account a customer gave them by phone or at the counter.
  'refund.account_change',
  'reconciliation.close',
  'user.cinema_change',
  'user.create',
  'user.update',
  'user.role_change',
  'user.ban',
  'user.unban',
  'user.password_reset',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_TARGET_TYPES = ['user', ...CATALOG_TARGETS] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

/** `{ field: [old, new] }`, changed fields only. Build it with `diffChanges`. */
export type AuditChanges = Record<string, [old: unknown, next: unknown]>;

export type AuditLog = {
  id: string;
  actorId: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string | null;
  targetKey: string | null;
  cinemaId: string | null;
  changes: AuditChanges | null;
  reason: string | null;
  ipAddress: string | null;
  requestId: string | null;
  createdAt: Date;
};

export type NewAuditLog = (
  { targetId: string; targetKey?: never } | { targetKey: string; targetId?: never }
) & {
  /** The employee who did it. */
  actorId: string;
  action: AuditAction;
  targetType: AuditTargetType;
  cinemaId?: string | null;
  changes?: AuditChanges;
  reason?: string;
  ipAddress?: string;
  requestId?: string;
};

/** Who does an action and from which request; controllers build it. */
export type AuditContext = Pick<NewAuditLog, 'actorId' | 'ipAddress' | 'requestId'>;

export type ListAuditLogsParams = {
  page: number;
  limit: number;
  actorId?: string;
  action?: AuditAction;
  targetType?: AuditTargetType;
  targetId?: string;
  /** Inclusive. */
  from?: Date;
  /** Inclusive. */
  to?: Date;
};

export type Operator = { auth: AuthContext; actor: AuditContext };
