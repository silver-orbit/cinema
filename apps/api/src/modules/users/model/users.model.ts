import type { Role } from '@repo/contracts';
import type { SortValue } from '@/common/requests';

/** `banned`: an admin locked the account; it cannot sign in by any provider. */
export const USER_STATUSES = ['active', 'banned'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** No secret here: passwords live in `auth_identities`. */
export type User = {
  id: string;
  email: string;
  /** Null until verified. */
  emailVerifiedAt: Date | null;
  fullName: string;
  phone: string | null;
  /** `YYYY-MM-DD`. */
  dateOfBirth: string | null;
  role: Role;
  cinemaId: string | null;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
};

/** What a user may change on their own profile. `undefined` keeps the value, `null` clears it. */
export type UpdateProfileParams = {
  fullName?: string;
  phone?: string | null;
  /** `YYYY-MM-DD`. */
  dateOfBirth?: string | null;
};

/** What an admin may change on any account. A new email counts as verified. */
export type AdminUpdateUserParams = UpdateProfileParams & {
  /** Lower case. */
  email?: string;
};

export type NewUser = {
  /** Lower case. */
  email: string;
  fullName: string;
  role: Role;
  cinemaId?: string | null;
  emailVerifiedAt: Date | null;
};

/** Roles an admin may create; customers register themselves. */
export const EMPLOYEE_ROLES = ['staff', 'manager', 'admin'] as const satisfies readonly Role[];
export type EmployeeRole = (typeof EMPLOYEE_ROLES)[number];

export const USER_SORT_FIELDS = ['createdAt', 'email', 'fullName'] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export type ListUsersParams = {
  page: number;
  limit: number;
  /** Part of the email or full name. */
  q?: string;
  role?: Role;
  status?: UserStatus;
  emailVerified?: boolean;
  /** The first one wins. */
  sort: SortValue<UserSortField>[];
};
