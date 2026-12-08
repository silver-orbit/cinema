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
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
};

/** A user as they see themselves on `/me`. */
export type Profile = User & {
  /** False for users who only sign in with Google. */
  hasPassword: boolean;
};

/** What a user may change on their own profile. `undefined` keeps the value, `null` clears it. */
export type ProfileChanges = {
  fullName?: string;
  phone?: string | null;
  /** `YYYY-MM-DD`. */
  dateOfBirth?: string | null;
};

export type NewUser = {
  /** Lower case. */
  email: string;
  fullName: string;
  role: Role;
  emailVerifiedAt: Date | null;
};

export const USER_SORT_FIELDS = ['createdAt', 'email', 'fullName'] as const;
export type UserSortField = (typeof USER_SORT_FIELDS)[number];

export type ListUsersParams = {
  page: number;
  limit: number;
  /** Part of the email or full name. */
  q?: string;
  role?: Role;
  status?: UserStatus;
  /** The first one wins. */
  sort: SortValue<UserSortField>[];
};
