import { vi } from 'vitest';
import { CinemaAdminStatus, RoomStatus, type ShowtimeSchedule } from '@/api/generated/model';
import type { SessionUser } from '@/features/auth/session';

export const CINEMA_ID = '11111111-1111-4111-8111-111111111111';
export const ROOM_ID = '22222222-2222-4222-8222-222222222222';
export const SHOWTIME_ID = '33333333-3333-4333-8333-333333333333';

export const adminUser: SessionUser = {
  id: 'u1',
  email: 'admin@cinema.local',
  fullName: 'Admin',
  phone: null,
  dateOfBirth: null,
  role: 'admin',
  cinemaId: null,
  emailVerified: true,
  createdAt: 'x',
};
export const managerUser: SessionUser = {
  ...adminUser,
  id: 'u2',
  role: 'manager',
  cinemaId: CINEMA_ID,
};
export const staffUser: SessionUser = { ...managerUser, id: 'u3', role: 'staff' };

export function makeSchedule(overrides: Partial<ShowtimeSchedule> = {}): ShowtimeSchedule {
  return {
    id: SHOWTIME_ID,
    cinemaId: CINEMA_ID,
    roomId: ROOM_ID,
    layoutId: 'l1',
    movieId: 'm1',
    movieVersionId: 'v1',
    status: 'draft',
    phase: 'draft',
    showDate: '2026-12-20',
    startAt: '2026-12-20T19:30:00+07:00',
    prerollMinutes: 10,
    durationMinutes: 140,
    endAt: '2026-12-20T22:00:00+07:00',
    blockedUntil: '2026-12-20T22:15:00+07:00',
    salesOpenAt: null,
    salesCloseAt: '2026-12-20T19:30:00+07:00',
    isOnSale: false,
    publishedAt: null,
    cancelledAt: null,
    cancelReason: null,
    cancelNote: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    cinema: { id: CINEMA_ID, name: 'Rap Demo' },
    room: { id: ROOM_ID, name: 'Room 1' },
    movie: { id: 'm1', title: 'Stellar Odyssey', slug: 'stellar-odyssey', posterUrl: null },
    version: {
      id: 'v1',
      dimension: '2D',
      experience: 'IMAX',
      audioLanguageCode: 'en',
      subtitleLanguageCode: 'vi',
    },
    layoutVersion: 3,
    ...overrides,
  };
}

export const cinemaAdmin = {
  id: CINEMA_ID,
  name: 'Rap Demo',
  slug: 'rap-demo',
  status: CinemaAdminStatus.active,
};

export const room = {
  id: ROOM_ID,
  cinemaId: CINEMA_ID,
  code: 'H1',
  name: 'Room 1',
  status: RoomStatus.active,
  experiences: ['STANDARD', 'IMAX'],
  supports3D: false,
  sellable: true,
  publishedLayout: { version: 3, seatCount: 20, capacity: 20 },
};

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export const err = (status: number, code: string, message: string, errors?: unknown[]) =>
  jsonResponse({ success: false, code, message, errors }, status);

export const page = (data: unknown[]) =>
  jsonResponse({
    success: true,
    data,
    meta: { page: 1, limit: 20, total: data.length, totalPages: 1 },
  });

export type Call = { method: string; url: string; body?: unknown };
export const calls: Call[] = [];

export type FetchMap = Record<string, (init?: RequestInit) => Response | Promise<Response>>;

export function stubFetch(map: FetchMap) {
  return vi.fn().mockImplementation((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const { pathname } = new URL(url, 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    for (const [key, handler] of Object.entries(map).sort((a, b) => b[0].length - a[0].length)) {
      const [keyMethod, keyPath] = key.includes(' ') ? key.split(' ') : ['GET', key];
      if (method === keyMethod && (pathname === keyPath || pathname.startsWith(`${keyPath}/`))) {
        return handler(init);
      }
    }
    return Promise.resolve(err(404, 'NOT_FOUND', 'nf'));
  });
}
