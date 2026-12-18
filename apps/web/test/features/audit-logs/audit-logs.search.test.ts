import { describe, expect, it } from 'vitest';
import { ListAuditLogsQueryParams } from '@/api/generated/zod/audit-logs/audit-logs.zod';
import {
  actionsForTargetType,
  formatAuditValue,
  getAuditTargetIdentifier,
  isInvertedDateRange,
  isKeyTargetType,
  PAGE_SIZE,
  parseAuditLogsParams,
  serializeAuditLogsParams,
  TARGET_TYPE_LABELS,
  toListAuditLogsParams,
  validateAuditLogsDraft,
} from '@/features/audit-logs/audit-logs.search';

const ACTOR_UUID = '11111111-1111-4111-8111-111111111111';
const TARGET_UUID = '22222222-2222-4222-8222-222222222222';

describe('parseAuditLogsParams', () => {
  it('returns defaults for empty params', () => {
    expect(parseAuditLogsParams(new URLSearchParams())).toEqual({
      page: 1,
      actorId: undefined,
      action: undefined,
      targetType: undefined,
      targetId: undefined,
      from: undefined,
      to: undefined,
    });
  });

  it('parses all valid fields', () => {
    const params = new URLSearchParams({
      page: '3',
      actorId: ` ${ACTOR_UUID} `,
      action: 'user.role_change',
      targetType: 'user',
      targetId: TARGET_UUID,
      from: '2026-12-01',
      to: '2026-12-17',
    });

    expect(parseAuditLogsParams(params)).toEqual({
      page: 3,
      actorId: ACTOR_UUID,
      action: 'user.role_change',
      targetType: 'user',
      targetId: TARGET_UUID,
      from: '2026-12-01',
      to: '2026-12-17',
    });
  });

  it('drops non-UUID actorId and targetId, invalid dates, and invalid enum values', () => {
    const params = new URLSearchParams({
      page: '-2',
      actorId: 'not-a-uuid',
      targetId: 'VIP',
      targetType: 'bogus',
      action: 'bogus.action',
      from: '2026-02-30',
      to: 'yesterday',
    });

    expect(parseAuditLogsParams(params)).toEqual({
      page: 1,
      actorId: undefined,
      action: undefined,
      targetType: undefined,
      targetId: undefined,
      from: undefined,
      to: undefined,
    });
  });

  it('drops an action that does not belong to the chosen targetType', () => {
    const params = new URLSearchParams({
      targetType: 'cinema',
      action: 'user.ban',
    });

    expect(parseAuditLogsParams(params)).toEqual({
      page: 1,
      actorId: undefined,
      action: undefined,
      targetType: 'cinema',
      targetId: undefined,
      from: undefined,
      to: undefined,
    });
  });
});

describe('serializeAuditLogsParams', () => {
  it('omits defaults and invalid UUIDs', () => {
    expect(
      serializeAuditLogsParams({
        page: 1,
        actorId: 'invalid',
        targetId: 'VIP',
      }).toString(),
    ).toBe('');
  });

  it('round-trips valid queries with parseAuditLogsParams', () => {
    const query = {
      page: 2,
      actorId: ACTOR_UUID,
      action: 'cinema.update' as const,
      targetType: 'cinema' as const,
      targetId: TARGET_UUID,
      from: '2026-12-10',
      to: '2026-12-17',
    };
    expect(parseAuditLogsParams(serializeAuditLogsParams(query))).toEqual(query);
  });
});

describe('validateAuditLogsDraft', () => {
  it('blocks inverted date ranges', () => {
    expect(isInvertedDateRange('2026-12-20', '2026-12-10')).toBe(true);
    expect(isInvertedDateRange('2026-12-10', '2026-12-10')).toBe(false);

    const errors = validateAuditLogsDraft({
      actorId: '',
      action: '__all__',
      targetType: '__all__',
      targetId: '',
      from: '2026-12-20',
      to: '2026-12-10',
    });
    expect(errors.dateRange).toBe('Start date cannot be after end date.');
  });

  it('rejects non-UUID actorId and targetId', () => {
    const errors = validateAuditLogsDraft({
      actorId: 'admin-1',
      action: '__all__',
      targetType: 'seat_type',
      targetId: 'VIP',
      from: '2026-12-10',
      to: '2026-12-10',
    });

    expect(errors.actorId).toMatch(/UUID/);
    expect(errors.targetId).toMatch(/UUID/);
    expect(errors.dateRange).toBeUndefined();
  });
});

describe('toListAuditLogsParams', () => {
  it('produces OpenAPI-valid query params with Vietnam UTC+7 inclusive date bounds', () => {
    const params = toListAuditLogsParams({
      page: 2,
      actorId: ACTOR_UUID,
      action: 'showtime.cancel',
      targetType: 'showtime',
      targetId: TARGET_UUID,
      from: '2026-12-10',
      to: '2026-12-17',
    });

    expect(params).toEqual({
      page: 2,
      limit: PAGE_SIZE,
      actorId: ACTOR_UUID,
      action: 'showtime.cancel',
      targetType: 'showtime',
      targetId: TARGET_UUID,
      from: '2026-12-10T00:00:00.000+07:00',
      to: '2026-12-17T23:59:59.999+07:00',
    });
    expect(ListAuditLogsQueryParams.safeParse(params).success).toBe(true);
  });

  it('never sends non-UUID targetId or inverted date ranges', () => {
    const params = toListAuditLogsParams({
      page: 1,
      targetId: 'VIP',
      actorId: 'not-uuid',
      from: '2026-12-20',
      to: '2026-12-10',
    });

    expect(params).toEqual({ page: 1, limit: PAGE_SIZE });
  });
});

describe('getAuditTargetIdentifier', () => {
  it('returns targetKey for seat_type, cinema_combo and cinema_concession', () => {
    expect(isKeyTargetType('seat_type')).toBe(true);
    expect(isKeyTargetType('cinema_combo')).toBe(true);
    expect(isKeyTargetType('cinema_concession')).toBe(true);
    expect(isKeyTargetType('concession')).toBe(false);
    expect(TARGET_TYPE_LABELS.concession).toBe('Concession');
    expect(TARGET_TYPE_LABELS.cinema_concession).toBe('Cinema concession');
    expect(TARGET_TYPE_LABELS.combo).toBe('Combo');
    expect(TARGET_TYPE_LABELS.cinema_combo).toBe('Cinema combo');

    expect(
      getAuditTargetIdentifier({
        targetType: 'seat_type',
        targetId: null,
        targetKey: 'VIP',
      }),
    ).toEqual({ kind: 'key', value: 'VIP' });

    expect(
      getAuditTargetIdentifier({
        targetType: 'cinema_combo',
        targetId: null,
        targetKey: 'cinema-1:combo-2',
      }),
    ).toEqual({ kind: 'key', value: 'cinema-1:combo-2' });

    expect(
      getAuditTargetIdentifier({
        targetType: 'cinema_concession',
        targetId: null,
        targetKey: 'cinema-1:concession-3',
      }),
    ).toEqual({ kind: 'key', value: 'cinema-1:concession-3' });
  });

  it('returns targetId for UUID-backed target types', () => {
    expect(
      getAuditTargetIdentifier({
        targetType: 'movie',
        targetId: TARGET_UUID,
        targetKey: null,
      }),
    ).toEqual({ kind: 'id', value: TARGET_UUID });
  });
});

describe('actionsForTargetType', () => {
  it('filters actions to the selected target type prefix', () => {
    expect(actionsForTargetType('seat_type')).toEqual([
      'seat_type.create',
      'seat_type.update',
      'seat_type.delete',
    ]);
  });

  it('returns only concession.* actions when filtering by concession (without cinema_concession.*)', () => {
    expect(actionsForTargetType('concession')).toEqual([
      'concession.create',
      'concession.update',
      'concession.delete',
      'concession.status_change',
    ]);
    expect(actionsForTargetType('cinema_concession')).toEqual([
      'cinema_concession.create',
      'cinema_concession.update',
      'cinema_concession.delete',
    ]);
  });
});

describe('formatAuditValue', () => {
  it('formats null, undefined, empty string, JSON objects, and HTML-like strings safely', () => {
    expect(formatAuditValue(null)).toEqual({ text: 'null', isNullish: true });
    expect(formatAuditValue(undefined)).toEqual({ text: '—', isNullish: true });
    expect(formatAuditValue('')).toEqual({ text: '""', isNullish: false });
    expect(formatAuditValue(42)).toEqual({ text: '42', isNullish: false });
    expect(formatAuditValue(false)).toEqual({ text: 'false', isNullish: false });
    expect(formatAuditValue('<script>alert(1)</script>')).toEqual({
      text: '<script>alert(1)</script>',
      isNullish: false,
    });
    expect(formatAuditValue({ active: true })).toEqual({
      text: '{\n  "active": true\n}',
      isNullish: false,
    });
  });
});
