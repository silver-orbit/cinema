import { z } from 'zod';
import {
  CinemaAdminStatus,
  type CinemaAdmin,
  type CreateCinemaRequest,
  type UpdateCinemaRequest,
} from '@/api/generated/model';
import { tKey } from '@/i18n';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isUuid(value: string | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Matches backend `ALLOWED_CINEMA_TRANSITIONS`: draft, then active or inactive, then closed. */
export const ALLOWED_CINEMA_TRANSITIONS: Readonly<
  Record<CinemaAdminStatus, readonly CinemaAdminStatus[]>
> = {
  [CinemaAdminStatus.draft]: [CinemaAdminStatus.active],
  [CinemaAdminStatus.active]: [CinemaAdminStatus.inactive],
  [CinemaAdminStatus.inactive]: [CinemaAdminStatus.active, CinemaAdminStatus.closed],
  [CinemaAdminStatus.closed]: [],
};

/** Converts a cinema name into a lower-case hyphenated slug (strips accents). */
export function slugifyCinemaName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 200)
    .replace(/-+$/g, '');
}

const requiredText = (max: number, requiredMessage: string, maxMessage: string) =>
  z
    .string()
    .trim()
    .min(1, requiredMessage)
    .max(max, maxMessage)
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin'));

export const cinemaFormSchema = z.object({
  name: requiredText(
    200,
    tKey('Cinema name is required', 'admin'),
    tKey('Cinema name must be at most 200 characters', 'admin'),
  ),
  slug: z
    .string()
    .trim()
    .min(1, tKey('Slug is required', 'admin'))
    .max(200, tKey('Slug must be at most 200 characters', 'admin'))
    .regex(SLUG_RE, tKey('Use lower-case letters, digits and single hyphens', 'admin')),
  streetAddress: requiredText(
    300,
    tKey('Street address is required', 'admin'),
    tKey('Street address must be at most 300 characters', 'admin'),
  ),
  ward: requiredText(
    100,
    tKey('Ward / Commune is required', 'admin'),
    tKey('Ward / Commune must be at most 100 characters', 'admin'),
  ),
  province: requiredText(
    100,
    tKey('Province / City is required', 'admin'),
    tKey('Province / City must be at most 100 characters', 'admin'),
  ),
  phone: z
    .string()
    .trim()
    .max(30, tKey('Phone must be at most 30 characters', 'admin'))
    .refine((v) => !v.includes('\0'), tKey('Must not contain a NUL character', 'admin')),
});

export type CinemaFormValues = z.infer<typeof cinemaFormSchema>;

export const EMPTY_CINEMA_FORM_VALUES: CinemaFormValues = {
  name: '',
  slug: '',
  streetAddress: '',
  ward: '',
  province: '',
  phone: '',
};

export function cinemaToFormValues(cinema: CinemaAdmin): CinemaFormValues {
  return {
    name: cinema.name,
    slug: cinema.slug,
    streetAddress: cinema.streetAddress,
    ward: cinema.ward,
    province: cinema.province,
    phone: cinema.phone ?? '',
  };
}

export function toCreateCinemaRequest(values: CinemaFormValues): CreateCinemaRequest {
  const phone = values.phone.trim();
  const payload: CreateCinemaRequest = {
    name: values.name.trim(),
    slug: values.slug.trim(),
    streetAddress: values.streetAddress.trim(),
    ward: values.ward.trim(),
    province: values.province.trim(),
  };
  if (phone.length > 0) payload.phone = phone;
  return payload;
}

/** Sends only modified editable fields; empty phone sends `null` to clear it. */
export function diffCinemaUpdate(
  current: CinemaAdmin,
  values: CinemaFormValues,
): UpdateCinemaRequest {
  const patch: UpdateCinemaRequest = {};

  const name = values.name.trim();
  if (name !== current.name) patch.name = name;

  const slug = values.slug.trim();
  if (slug !== current.slug) patch.slug = slug;

  const streetAddress = values.streetAddress.trim();
  if (streetAddress !== current.streetAddress) patch.streetAddress = streetAddress;

  const ward = values.ward.trim();
  if (ward !== current.ward) patch.ward = ward;

  const province = values.province.trim();
  if (province !== current.province) patch.province = province;

  const phone = values.phone.trim() || null;
  if (phone !== current.phone) patch.phone = phone;

  return patch;
}
