import { z } from 'zod';
import {
  CinemaAdminStatus,
  type CinemaAdmin,
  type CreateCinemaRequest,
  type UpdateCinemaRequest,
} from '@/api/generated/model';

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

const requiredText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`)
    .refine((v) => !v.includes('\0'), 'Must not contain a NUL character');

export const cinemaFormSchema = z.object({
  name: requiredText('Cinema name', 200),
  slug: z
    .string()
    .trim()
    .min(1, 'Slug is required')
    .max(200, 'Slug must be at most 200 characters')
    .regex(SLUG_RE, 'Use lower-case letters, digits and single hyphens'),
  streetAddress: requiredText('Street address', 300),
  ward: requiredText('Ward / Commune', 100),
  province: requiredText('Province / City', 100),
  phone: z
    .string()
    .trim()
    .max(30, 'Phone must be at most 30 characters')
    .refine((v) => !v.includes('\0'), 'Must not contain a NUL character'),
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
