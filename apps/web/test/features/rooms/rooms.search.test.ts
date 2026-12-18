import { describe, expect, it } from 'vitest';
import {
  parseRoomsParams,
  serializeRoomsParams,
  toListRoomsParams,
} from '@/features/rooms/rooms.search';

describe('parseRoomsParams', () => {
  it('defaults to page 1 and createdAt:desc', () => {
    expect(parseRoomsParams(new URLSearchParams())).toEqual({
      q: undefined,
      status: undefined,
      experience: undefined,
      supports3D: undefined,
      page: 1,
      sort: { id: 'createdAt', desc: true },
    });
  });

  it('parses all filters', () => {
    const q = parseRoomsParams(
      new URLSearchParams('q=hall&status=active&experience=IMAX&supports3D=true&page=2&sort=name'),
    );
    expect(q).toEqual({
      q: 'hall',
      status: 'active',
      experience: 'IMAX',
      supports3D: true,
      page: 2,
      sort: { id: 'name', desc: false },
    });
  });

  it('drops invalid values', () => {
    const q = parseRoomsParams(
      new URLSearchParams('status=nope&experience=ULTRA&supports3D=yes&page=0&sort=nope'),
    );
    expect(q).toEqual({
      q: undefined,
      status: undefined,
      experience: undefined,
      supports3D: undefined,
      page: 1,
      sort: { id: 'createdAt', desc: true },
    });
  });
});

describe('serializeRoomsParams', () => {
  it('round-trips and omits defaults', () => {
    expect(
      serializeRoomsParams({
        q: undefined,
        status: undefined,
        experience: undefined,
        supports3D: undefined,
        page: 1,
        sort: { id: 'createdAt', desc: true },
      }),
    ).toEqual(new URLSearchParams());
    expect(
      serializeRoomsParams({
        q: 'x',
        status: 'draft',
        experience: '4DX',
        supports3D: false,
        page: 3,
        sort: { id: 'code', desc: false },
      }).toString(),
    ).toBe('q=x&status=draft&experience=4DX&supports3D=false&page=3&sort=code');
  });
});

describe('toListRoomsParams', () => {
  it('maps filters to API params', () => {
    expect(
      toListRoomsParams({
        q: 'hall',
        status: 'inactive',
        experience: 'SCREENX',
        supports3D: true,
        page: 2,
        sort: { id: 'name', desc: false },
      }),
    ).toEqual({
      q: 'hall',
      status: 'inactive',
      experience: 'SCREENX',

      page: 2,
      limit: 20,
      sort: ['name:asc'],
      supports3D: true,
    });
  });
});
