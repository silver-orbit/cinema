import { isDeepStrictEqual } from 'node:util';
import type { AuditChanges } from '../model/audit-logs.model';

/** Never logged, even when a caller lists them. */
const SENSITIVE_FIELDS: ReadonlySet<string> = new Set([
  'password',
  'currentPassword',
  'newPassword',
  'passwordHash',
  'secretHash',
  'token',
  'refreshToken',
]);

/** The listed fields whose value changed, as `{ field: [old, new] }`. Dates become ISO strings. */
export function diffChanges<T extends object>(
  before: T,
  after: T,
  fields: readonly (keyof T & string)[],
): AuditChanges {
  const changes: AuditChanges = {};
  for (const field of fields) {
    if (SENSITIVE_FIELDS.has(field)) continue;
    const old = toJsonValue(before[field]);
    const next = toJsonValue(after[field]);
    if (!isDeepStrictEqual(old, next)) changes[field] = [old, next];
  }
  return changes;
}

function toJsonValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value ?? null;
}
