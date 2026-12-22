import { isCinemaRole, passwordSchema } from '@repo/contracts';
import { z } from 'zod';
import {
  CreateUserRequestRole,
  type BanUserRequest,
  type ChangeUserCinemaRequest,
  type ChangeUserRoleRequest,
  type CreateUserRequest,
  type UpdateUserRequest,
  type UserAdmin,
  type UserAdminRole,
} from '@/api/generated/model';
import { MIN_DATE_OF_BIRTH, todayInVietnam } from '@/features/account/profile.schema';
import { isUuid, USER_ROLES } from '@/features/users/users.search';

export const EMPLOYEE_ROLES = [
  CreateUserRequestRole.staff,
  CreateUserRequestRole.manager,
  CreateUserRequestRole.admin,
] as const;

export type EmployeeRole = (typeof EMPLOYEE_ROLES)[number];

/** `0` or `+84`, then 9 digits (matches apps/api/src/modules/users/http/profile-fields.ts). */
const VIETNAMESE_PHONE = /^(0|\+84)\d{9}$/;
const isoDateSchema = z.iso.date();

export const BAN_REASON_MAX_LENGTH = 500;

export function createAdminUserProfileSchema(today = todayInVietnam()) {
  return z.object({
    fullName: z
      .string()
      .trim()
      .min(1, 'Full name is required')
      .max(100, 'Full name must be at most 100 characters'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(
        z.email('Enter a valid email address').max(254, 'Email must be at most 254 characters'),
      ),
    phone: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || VIETNAMESE_PHONE.test(value),
        'Phone must start with 0 or +84 followed by 9 digits',
      ),
    dateOfBirth: z
      .string()
      .trim()
      .refine(
        (value) => value === '' || isoDateSchema.safeParse(value).success,
        'Enter a valid date (YYYY-MM-DD)',
      )
      .refine(
        (value) => value === '' || value >= MIN_DATE_OF_BIRTH,
        `Date of birth must not be before ${MIN_DATE_OF_BIRTH}`,
      )
      .refine((value) => value === '' || value <= today, 'Date of birth cannot be in the future'),
  });
}

export type AdminUserProfileValues = {
  fullName: string;
  email: string;
  phone: string;
  dateOfBirth: string;
};

export function userToProfileFormValues(
  user: Pick<UserAdmin, 'fullName' | 'email' | 'phone' | 'dateOfBirth'>,
): AdminUserProfileValues {
  return {
    fullName: user.fullName,
    email: user.email,
    phone: user.phone ?? '',
    dateOfBirth: user.dateOfBirth ?? '',
  };
}

/**
 * Returns only profile fields whose normalized value changed compared to `user`.
 * Clearing `phone` or `dateOfBirth` sends `null` so the API removes the stored value.
 */
export function diffAdminUserUpdate(
  user: Pick<UserAdmin, 'fullName' | 'email' | 'phone' | 'dateOfBirth'>,
  current: AdminUserProfileValues,
): UpdateUserRequest {
  const patch: UpdateUserRequest = {};

  const nextFullName = current.fullName.trim();
  if (nextFullName !== user.fullName.trim()) {
    patch.fullName = nextFullName;
  }

  const nextEmail = current.email.trim().toLowerCase();
  if (nextEmail !== user.email.trim().toLowerCase()) {
    patch.email = nextEmail;
  }

  const initialPhone = user.phone?.trim() || null;
  const nextPhone = current.phone.trim() || null;
  if (nextPhone !== initialPhone) {
    patch.phone = nextPhone;
  }

  const initialDob = user.dateOfBirth?.trim() || null;
  const nextDob = current.dateOfBirth.trim() || null;
  if (nextDob !== initialDob) {
    patch.dateOfBirth = nextDob;
  }

  return patch;
}

export type ChangeUserRoleValues = {
  role: UserAdminRole;
  cinemaId: string;
};

const userRoleSchema = z.enum(USER_ROLES as [UserAdminRole, ...UserAdminRole[]]);

/**
 * Enforces the #105 cinema assignment rule for `PATCH /admin/users/:id/role`:
 * entering a cinema role (`staff` / `manager`) without an existing cinema requires a cinema UUID.
 */
export function createChangeUserRoleSchema(hasExistingCinema: boolean) {
  return z
    .object({
      role: userRoleSchema,
      cinemaId: z.string(),
    })
    .superRefine((data, ctx) => {
      if (isCinemaRole(data.role) && !hasExistingCinema && !isUuid(data.cinemaId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['cinemaId'],
          message: 'Select a cinema for staff and manager roles',
        });
      }
    });
}

/**
 * Builds the `PATCH /admin/users/:id/role` payload per #105:
 * - Entering a cinema role from admin/customer includes the chosen `cinemaId`.
 * - Switching between `staff` and `manager` omits `cinemaId` so the API keeps the current cinema.
 * - Switching to `admin` or `customer` omits `cinemaId` so the API clears it.
 */
export function buildChangeUserRoleRequest(
  user: Pick<UserAdmin, 'cinemaId'>,
  values: ChangeUserRoleValues,
): ChangeUserRoleRequest {
  if (isCinemaRole(values.role) && !user.cinemaId) {
    return {
      role: values.role,
      cinemaId: values.cinemaId,
    };
  }
  return { role: values.role };
}

export const banUserSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(BAN_REASON_MAX_LENGTH, `Reason must be at most ${BAN_REASON_MAX_LENGTH} characters`)
    .refine((value) => !value.includes('\0'), 'Reason cannot contain null characters'),
});

export type BanUserValues = z.infer<typeof banUserSchema>;

/** Always returns an object so `application/json` POST bodies are valid JSON even when empty. */
export function toBanUserRequest(values: BanUserValues): BanUserRequest {
  const trimmed = values.reason.trim();
  return trimmed ? { reason: trimmed } : {};
}

export const resetUserPasswordSchema = z
  .object({
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm the new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type ResetUserPasswordValues = z.infer<typeof resetUserPasswordSchema>;

export const createEmployeeSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(1, 'Full name is required')
      .max(100, 'Full name must be at most 100 characters'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(
        z.email('Enter a valid email address').max(254, 'Email must be at most 254 characters'),
      ),
    role: z.enum(EMPLOYEE_ROLES),
    cinemaId: z.string(),
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Please confirm the password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
  .superRefine((data, ctx) => {
    if (isCinemaRole(data.role) && !isUuid(data.cinemaId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['cinemaId'],
        message: 'Select a cinema for staff and manager roles',
      });
    }
    if (!isCinemaRole(data.role) && data.cinemaId !== '') {
      ctx.addIssue({
        code: 'custom',
        path: ['cinemaId'],
        message: 'Admin accounts cannot be assigned to a cinema',
      });
    }
  });

export type CreateEmployeeValues = z.infer<typeof createEmployeeSchema>;

/** Builds the `POST /admin/users` payload per #56 and #105; always omits `cinemaId` for admins. */
export function buildCreateUserRequest(values: CreateEmployeeValues): CreateUserRequest {
  const base = {
    fullName: values.fullName.trim(),
    email: values.email.trim().toLowerCase(),
    role: values.role,
    password: values.password,
  };
  if (isCinemaRole(values.role)) {
    return {
      ...base,
      cinemaId: values.cinemaId,
    };
  }
  return base;
}

export const assignUserCinemaSchema = z.object({
  cinemaId: z.string().refine(isUuid, 'Select a cinema to assign'),
});

export type AssignUserCinemaValues = z.infer<typeof assignUserCinemaSchema>;

export function toChangeUserCinemaRequest(values: AssignUserCinemaValues): ChangeUserCinemaRequest {
  return { cinemaId: values.cinemaId };
}
