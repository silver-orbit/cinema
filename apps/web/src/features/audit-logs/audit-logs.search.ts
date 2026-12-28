import { z } from 'zod';
import {
  AuditLogAction,
  AuditLogTargetType,
  type AuditLog,
  type ListAuditLogsAction,
  type ListAuditLogsParams,
  type ListAuditLogsTargetType,
} from '@/api/generated/model';
import { tKey } from '@/i18n';

export const PAGE_SIZE = 20;

const VIETNAM_OFFSET = '+07:00';

const uuidSchema = z.uuid();
const isoDateSchema = z.iso.date();

export const AUDIT_TARGET_TYPES = Object.values(AuditLogTargetType);
export const AUDIT_ACTIONS = Object.values(AuditLogAction);

const TARGET_TYPE_SET = new Set<string>(AUDIT_TARGET_TYPES);
const ACTION_SET = new Set<string>(AUDIT_ACTIONS);

/** Target types identified by a string key (`targetKey`) rather than a UUID (`targetId`). */
const KEY_TARGET_TYPES = new Set<string>([
  AuditLogTargetType.seat_type,
  AuditLogTargetType.cinema_combo,
  AuditLogTargetType.cinema_concession,
]);

export const TARGET_TYPE_LABELS: Record<AuditLogTargetType, string> = {
  user: tKey('User', 'admin'),
  cinema: tKey('Cinema', 'admin'),
  room: tKey('Room', 'admin'),
  seat_type: tKey('Seat type', 'admin'),
  room_layout: tKey('Room layout', 'admin'),
  seat: tKey('Seat', 'admin'),
  movie: tKey('Movie', 'admin'),
  movie_version: tKey('Movie version', 'admin'),
  showtime: tKey('Showtime', 'admin'),
  price_list: tKey('Price list', 'admin'),
  combo: tKey('Combo', 'admin'),
  cinema_combo: tKey('Cinema combo', 'admin'),
  concession: tKey('Concession', 'admin'),
  cinema_concession: tKey('Cinema concession', 'admin'),
  refund: tKey('Refund', 'admin'),
  reconciliation: tKey('Reconciliation', 'admin'),
};

export type AuditLogsQuery = {
  page: number;
  actorId?: string;
  action?: ListAuditLogsAction;
  targetType?: ListAuditLogsTargetType;
  targetId?: string;
  /** Inclusive start date (`YYYY-MM-DD`) in Vietnam time (UTC+7). */
  from?: string;
  /** Inclusive end date (`YYYY-MM-DD`) in Vietnam time (UTC+7). */
  to?: string;
};

export type AuditLogsFilterDraft = {
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  from: string;
  to: string;
};

export type AuditLogsFilterErrors = {
  actorId?: string;
  targetId?: string;
  dateRange?: string;
};

export function isUuid(value: string): boolean {
  return uuidSchema.safeParse(value).success;
}

export function isIsoDate(value: string): boolean {
  return isoDateSchema.safeParse(value).success;
}

export function isInvertedDateRange(from?: string, to?: string): boolean {
  if (!from || !to) return false;
  if (!isIsoDate(from) || !isIsoDate(to)) return false;
  return from > to;
}

export function isKeyTargetType(targetType: string): boolean {
  return KEY_TARGET_TYPES.has(targetType);
}

/**
 * Returns the target identifier to display for an audit log row.
 * Key-backed resources (`seat_type`, `cinema_combo`, `cinema_concession`) use `targetKey`; others use `targetId`.
 */
export function getAuditTargetIdentifier(
  log: Pick<AuditLog, 'targetType' | 'targetId' | 'targetKey'>,
): { kind: 'key' | 'id'; value: string | null } {
  if (isKeyTargetType(log.targetType)) {
    if (log.targetKey !== null) return { kind: 'key', value: log.targetKey };
    return { kind: 'id', value: log.targetId };
  }
  if (log.targetId !== null) return { kind: 'id', value: log.targetId };
  if (log.targetKey !== null) return { kind: 'key', value: log.targetKey };
  return { kind: 'id', value: null };
}

/** Actions belonging to a specific target type (or all actions when omitted). */
export function actionsForTargetType(targetType?: string): ListAuditLogsAction[] {
  if (!targetType || !TARGET_TYPE_SET.has(targetType)) return AUDIT_ACTIONS;
  const prefix = `${targetType}.`;
  return AUDIT_ACTIONS.filter((action) => action.startsWith(prefix));
}

function parseUuidParam(value: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed && isUuid(trimmed) ? trimmed : undefined;
}

function parseDateParam(value: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed && isIsoDate(trimmed) ? trimmed : undefined;
}

function parseActionParam(value: string | null): ListAuditLogsAction | undefined {
  const trimmed = value?.trim();
  return trimmed && ACTION_SET.has(trimmed) ? (trimmed as ListAuditLogsAction) : undefined;
}

function parseTargetTypeParam(value: string | null): ListAuditLogsTargetType | undefined {
  const trimmed = value?.trim();
  return trimmed && TARGET_TYPE_SET.has(trimmed) ? (trimmed as ListAuditLogsTargetType) : undefined;
}

export function parseAuditLogsParams(params: URLSearchParams): AuditLogsQuery {
  const page = Number(params.get('page'));
  const targetType = parseTargetTypeParam(params.get('targetType'));
  const rawAction = parseActionParam(params.get('action'));
  const action =
    rawAction && (!targetType || rawAction.startsWith(`${targetType}.`)) ? rawAction : undefined;

  return {
    page: Number.isInteger(page) && page >= 1 ? page : 1,
    actorId: parseUuidParam(params.get('actorId')),
    action,
    targetType,
    targetId: parseUuidParam(params.get('targetId')),
    from: parseDateParam(params.get('from')),
    to: parseDateParam(params.get('to')),
  };
}

/** Serializes the query back to URLSearchParams, omitting defaults and invalid UUIDs. */
export function serializeAuditLogsParams(query: AuditLogsQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.actorId && isUuid(query.actorId)) params.set('actorId', query.actorId);
  if (query.action) params.set('action', query.action);
  if (query.targetType) params.set('targetType', query.targetType);
  if (query.targetId && isUuid(query.targetId)) params.set('targetId', query.targetId);
  if (query.from && isIsoDate(query.from)) params.set('from', query.from);
  if (query.to && isIsoDate(query.to)) params.set('to', query.to);
  if (query.page > 1) params.set('page', String(query.page));
  return params;
}

/** Validates filter inputs before applying them or sending them to the API. */
export function validateAuditLogsDraft(draft: AuditLogsFilterDraft): AuditLogsFilterErrors {
  const errors: AuditLogsFilterErrors = {};
  const actorId = draft.actorId.trim();
  const targetId = draft.targetId.trim();
  const from = draft.from.trim();
  const to = draft.to.trim();

  if (actorId && !isUuid(actorId)) {
    errors.actorId = tKey('Actor ID must be a valid UUID.', 'admin');
  }
  if (targetId && !isUuid(targetId)) {
    errors.targetId = tKey(
      'Target ID must be a valid UUID. Key-based resources cannot be filtered by Target ID.',
      'admin',
    );
  }
  if ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) {
    errors.dateRange = tKey('Enter valid calendar dates.', 'admin');
  } else if (isInvertedDateRange(from, to)) {
    errors.dateRange = tKey('Start date cannot be after end date.', 'admin');
  }
  return errors;
}

/**
 * Converts a parsed query into OpenAPI `GET /admin/audit-logs` query parameters.
 * Only sends `actorId` and `targetId` when they are valid UUIDs, and converts
 * calendar dates to inclusive Vietnam time (`+07:00`) ISO 8601 bounds.
 */
export function toListAuditLogsParams(query: AuditLogsQuery): ListAuditLogsParams {
  const inverted = isInvertedDateRange(query.from, query.to);
  return {
    page: query.page,
    limit: PAGE_SIZE,
    ...(query.actorId && isUuid(query.actorId) ? { actorId: query.actorId } : {}),
    ...(query.action ? { action: query.action } : {}),
    ...(query.targetType ? { targetType: query.targetType } : {}),
    ...(query.targetId && isUuid(query.targetId) ? { targetId: query.targetId } : {}),
    ...(!inverted && query.from && isIsoDate(query.from)
      ? { from: `${query.from}T00:00:00.000${VIETNAM_OFFSET}` }
      : {}),
    ...(!inverted && query.to && isIsoDate(query.to)
      ? { to: `${query.to}T23:59:59.999${VIETNAM_OFFSET}` }
      : {}),
  };
}

export type FormattedAuditValue = {
  text: string;
  isNullish: boolean;
};

/**
 * Formats any before/after change value as safe plain text so `null`, primitives,
 * objects and HTML-like strings always render literally without HTML evaluation.
 */
export function formatAuditValue(value: unknown): FormattedAuditValue {
  if (value === null) return { text: 'null', isNullish: true };
  if (value === undefined) return { text: '—', isNullish: true };
  if (typeof value === 'string') {
    return value === '' ? { text: '""', isNullish: false } : { text: value, isNullish: false };
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return { text: String(value), isNullish: false };
  }
  try {
    return { text: JSON.stringify(value, null, 2), isNullish: false };
  } catch {
    return { text: String(value), isNullish: false };
  }
}

export type AuditActionTone = 'create' | 'destructive' | 'update';

/** Semantic badge tone derived from the action verb, mapped to design tokens in the UI. */
export function getActionTone(action: AuditLogAction): AuditActionTone {
  const verb = action.split('.')[1] ?? '';
  if (verb === 'create' || verb === 'publish' || verb === 'unban') return 'create';
  if (verb === 'delete' || verb === 'ban' || verb === 'cancel' || verb === 'archive') {
    return 'destructive';
  }
  return 'update';
}
