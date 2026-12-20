import { getGetUserQueryKey, getListUsersQueryKey } from '@/api/generated/endpoints/users/users';
import type { ListUsersParams } from '@/api/generated/model';

/**
 * Canonical TanStack Query keys for admin user queries, shared with #141 and #142
 * so mutations invalidate or update the exact cache entries rendered by #140.
 */
export const userQueryKeys = {
  lists: () => getListUsersQueryKey(),
  list: (params?: ListUsersParams) => getListUsersQueryKey(params),
  detail: (id: string) => getGetUserQueryKey(id),
};
