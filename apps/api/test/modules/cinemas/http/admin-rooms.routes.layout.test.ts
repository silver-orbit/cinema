import type { AdminLayoutsController } from '@/modules/cinemas/http/admin-layouts.controller';
import { adminLayoutsRoutes } from '@/modules/cinemas/http/admin-layouts.routes';
import type { AdminRoomsController } from '@/modules/cinemas/http/admin-rooms.controller';
import { adminRoomsRoutes } from '@/modules/cinemas/http/admin-rooms.routes';
import { expect, it } from 'vitest';
it('declares layouts:read for operational reads and layouts:manage for draft mutations', () => {
  const dummyController = {} as AdminLayoutsController;
  const groups = [
    adminLayoutsRoutes(dummyController),
    ...adminRoomsRoutes({} as AdminRoomsController),
  ];

  const byKey = new Map(
    groups
      .flatMap((group) => group.routes)
      .map((r) => [`${r.method.toUpperCase()} ${r.operationId}`, r]),
  );

  expect(byKey.get('GET listRoomLayouts')?.access).toEqual({
    mode: 'authenticated',
    permission: 'layouts:read',
  });
  expect(byKey.get('GET getRoomLayout')?.access).toEqual({
    mode: 'authenticated',
    permission: 'layouts:read',
  });
  expect(byKey.get('DELETE deleteLayoutDraft')?.access).toEqual({
    mode: 'authenticated',
    permission: 'layouts:manage',
  });
  expect(byKey.get('DELETE deleteLayoutDraft')?.status).toBe(204);
  expect(byKey.get('POST copyLayoutDraft')?.access).toEqual({
    mode: 'authenticated',
    permission: 'layouts:manage',
  });
  expect(byKey.get('POST copyLayoutDraft')?.status).toBe(201);
});
