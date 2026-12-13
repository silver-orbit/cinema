/** A new action also needs a migration: `audit_logs.action` has a CHECK. */
export const AUDIT_ACTIONS = [
  'user.create',
  'user.update',
  'user.role_change',
  'user.ban',
  'user.unban',
  'user.password_reset',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_TARGET_TYPES = ['user'] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

/** `{ field: [old, new] }`, changed fields only. Build it with `diffChanges`. */
export type AuditChanges = Record<string, [old: unknown, next: unknown]>;

export type AuditLog = {
  id: string;
  actorId: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  changes: AuditChanges | null;
  reason: string | null;
  ipAddress: string | null;
  requestId: string | null;
  createdAt: Date;
};

export type NewAuditLog = {
  /** The employee who did it. */
  actorId: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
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
