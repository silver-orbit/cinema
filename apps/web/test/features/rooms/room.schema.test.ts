import { describe, expect, it } from 'vitest';
import { RoomStatus, type Room } from '@/api/generated/model';
import { diffRoom, roomFormSchema } from '@/features/rooms/room.schema';

const valid = roomFormSchema.parse({
  code: 'S1',
  name: 'Screen 1',
  experiences: ['STANDARD'],
  supports3D: false,
});

describe('roomFormSchema', () => {
  it('requires experiences and supports3D', () => {
    expect(roomFormSchema.safeParse({ code: 'S1', name: 'Screen 1' }).success).toBe(false);
  });

  it('rejects empty code, overlong name, and empty experiences', () => {
    expect(roomFormSchema.safeParse({ ...valid, code: '   ' }).success).toBe(false);
    expect(roomFormSchema.safeParse({ ...valid, name: 'x'.repeat(201) }).success).toBe(false);
    expect(roomFormSchema.safeParse({ ...valid, experiences: [] }).success).toBe(false);
  });

  it('trims code and accepts multiple unique experiences', () => {
    const parsed = roomFormSchema.parse({
      ...valid,
      code: '  S9  ',
      experiences: ['STANDARD', 'IMAX', '4DX'],
    });
    expect(parsed.code).toBe('S9');
    expect(parsed.experiences).toHaveLength(3);
  });

  it('rejects duplicate experiences', () => {
    expect(roomFormSchema.safeParse({ ...valid, experiences: ['IMAX', 'IMAX'] }).success).toBe(
      false,
    );
  });
});

describe('diffRoom', () => {
  const room: Room = {
    id: 'r1',
    cinemaId: 'c1',
    code: 'S1',
    name: 'Screen 1',
    experiences: ['STANDARD'],
    supports3D: false,
    status: RoomStatus.active,
    sellable: true,
    publishedLayout: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };

  it('returns empty when nothing changed', () => {
    expect(diffRoom(room, valid)).toEqual({});
  });

  it('sends only changed fields', () => {
    expect(diffRoom(room, { ...valid, name: 'Hall A' })).toEqual({ name: 'Hall A' });
    expect(diffRoom(room, { ...valid, supports3D: true })).toEqual({
      supports3D: true,
    });
  });

  it('treats experiences as a set (order-insensitive), sends array when content differs', () => {
    expect(
      diffRoom(
        { ...room, experiences: ['IMAX', 'STANDARD'] },
        { ...valid, experiences: ['STANDARD', 'IMAX'] },
      ),
    ).toEqual({});
    expect(diffRoom(room, { ...valid, experiences: ['STANDARD', '4DX'] })).toEqual({
      experiences: ['STANDARD', '4DX'],
    });
  });
});
