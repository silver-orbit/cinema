import { composeApi } from '@/app.module';
import { AccessTokenService } from '@/common/auth';
import { TmdbClient } from '@/modules/movies';
import { buildOpenApiDocument } from '@/openapi';
import { createDb } from '@repo/backend/database';
import { testConfig, testEnv } from '@test/support/helpers';
import { expect, it, vi } from 'vitest';

it('composes HTTP and jobs without acquiring a connection or calling integrations', async () => {
  const db = createDb('api', testEnv());
  const acquire = vi
    .spyOn(db.client, 'acquireConnection')
    .mockRejectedValue(new Error('Unexpected database access'));
  const external = vi.fn(async (): Promise<never> => {
    throw new Error('Unexpected upstream call');
  });
  const config = testConfig();
  try {
    const { routeGroups } = composeApi({
      db,
      accessTokens: new AccessTokenService(config.auth.jwt),
      otp: { issueCode: external, verifyCode: external, holdCooldown: external, ttlMinutes: 10 },
      mailer: { send: external },
      lookupSessions: { ttlSeconds: 600, create: external, find: external, end: external },
      payments: {
        createLink: external,
        cancel: external,
        listAttempts: external,
        transferNotes: external,
        listReconciliations: external,
        getReconciliation: external,
        closeReconciliation: external,
      },
      http: { allowedOrigins: [] },
      chats: {
        open: vi.fn(),
        isReady: vi.fn(),
        list: vi.fn(),
        get: vi.fn(),
        rename: vi.fn(),
        delete: vi.fn(),
      },
      chatQuota: { take: vi.fn(), giveBack: vi.fn() },
      tmdb: new TmdbClient(config.tmdb),
    });
    const spec = buildOpenApiDocument(routeGroups);
    const operations = routeGroups.flatMap((g) =>
      g.routes.map((r) => ({ id: r.operationId, tag: g.tag, access: r.access })),
    );
    for (const [id, tag, permission] of [
      ['createRoom', 'Rooms', 'rooms:manage'],
      ['createMovieVersion', 'Movie versions', 'movie-versions:manage'],
      ['updateSeatStatus', 'Seats', 'seats:manage'],
      ['listAuditLogs', 'Audit logs', 'audit-logs:read'],
    ]) {
      expect(operations.find((op) => op.id === id)).toMatchObject({
        tag,
        access: { mode: 'authenticated', permission },
      });
    }
    expect(spec.paths?.['/catalog/cinemas/{id}/concessions']?.get?.tags).toEqual(['Concessions']);
    expect(spec.paths?.['/catalog/showtimes/{id}/seats']?.get?.security).toEqual([]);
    expect(acquire).not.toHaveBeenCalled();
    expect(external).not.toHaveBeenCalled();
  } finally {
    acquire.mockRestore();
    await db.destroy();
  }
});
