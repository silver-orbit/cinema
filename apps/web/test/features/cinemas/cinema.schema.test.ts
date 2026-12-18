import { describe, expect, it } from 'vitest';
import { CinemaAdminStatus, type CinemaAdmin } from '@/api/generated/model';
import {
  ALLOWED_CINEMA_TRANSITIONS,
  cinemaFormSchema,
  cinemaToFormValues,
  diffCinemaUpdate,
  isUuid,
  slugifyCinemaName,
  toCreateCinemaRequest,
} from '@/features/cinemas/cinema.schema';

const sampleCinema: CinemaAdmin = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'CTS Landmark 81',
  slug: 'cts-landmark-81',
  streetAddress: '720A Điện Biên Phủ',
  ward: 'Phường Thạnh Mỹ Tây',
  province: 'TP. Hồ Chí Minh',
  phone: '1900 1234',
  status: CinemaAdminStatus.draft,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};

describe('cinema.schema', () => {
  it('slugifies Vietnamese cinema names cleanly', () => {
    expect(slugifyCinemaName('Rạp Chiếu Phim Đồng Khởi 1!')).toBe('rap-chieu-phim-dong-khoi-1');
  });

  it('validates required fields and omits blank phone on create', () => {
    const parsed = cinemaFormSchema.safeParse({
      name: 'CTS Thảo Điền',
      slug: 'cts-thao-dien',
      streetAddress: '159 Xa lộ Hà Nội',
      ward: 'Phường Thảo Điền',
      province: 'TP. Hồ Chí Minh',
      phone: '   ',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(toCreateCinemaRequest(parsed.data)).toEqual({
        name: 'CTS Thảo Điền',
        slug: 'cts-thao-dien',
        streetAddress: '159 Xa lộ Hà Nội',
        ward: 'Phường Thảo Điền',
        province: 'TP. Hồ Chí Minh',
      });
    }
  });

  it('rejects invalid slugs and empty required fields', () => {
    const bad = cinemaFormSchema.safeParse({
      name: '',
      slug: 'Bad_Slug!',
      streetAddress: '',
      ward: '',
      province: '',
      phone: '123',
    });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      const fields = bad.error.issues.map((i) => i.path[0]);
      expect(fields).toEqual(['name', 'slug', 'streetAddress', 'ward', 'province']);
    }
  });

  it('diffs only modified fields and sends null to clear phone', () => {
    const values = cinemaToFormValues(sampleCinema);
    expect(diffCinemaUpdate(sampleCinema, values)).toEqual({});

    expect(
      diffCinemaUpdate(sampleCinema, {
        ...values,
        name: 'CTS Landmark 81 VIP',
        phone: '',
      }),
    ).toEqual({
      name: 'CTS Landmark 81 VIP',
      phone: null,
    });
  });

  it('matches backend transition graph and UUID validation', () => {
    expect(ALLOWED_CINEMA_TRANSITIONS.draft).toEqual(['active']);
    expect(ALLOWED_CINEMA_TRANSITIONS.active).toEqual(['inactive']);
    expect(ALLOWED_CINEMA_TRANSITIONS.inactive).toEqual(['active', 'closed']);
    expect(ALLOWED_CINEMA_TRANSITIONS.closed).toEqual([]);
    expect(isUuid(sampleCinema.id)).toBe(true);
    expect(isUuid('nope')).toBe(false);
  });
});
