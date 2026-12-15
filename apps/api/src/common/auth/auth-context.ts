import type { Role } from '@repo/contracts';

/** The caller of a request, read from the access token. */
export type AuthContext = {
  userId: string;
  sessionId: string;
  role: Role;
  cinemaId?: string;
};
