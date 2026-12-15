export const AUTH_PROVIDERS = ['password', 'google'] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export const SESSION_REVOKED_REASONS = [
  'logout',
  'logout_all',
  'session_deleted',
  'session_limit',
  'replay',
  'password_changed',
  'password_reset',
  'account_banned',
  'google_linked',
  'role_changed',
  'cinema_changed',
] as const;
export type SessionRevokedReason = (typeof SESSION_REVOKED_REASONS)[number];

/** `password`: `secretHash` is the bcrypt hash. */
export type AuthIdentity = {
  id: string;
  userId: string;
  provider: AuthProvider;
  secretHash: string | null;
};

export type AuthSession = {
  id: string;
  userId: string;
  remember: boolean;
  createdAt: Date;
  lastRefreshedAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  revokedAt: Date | null;
  revokedReason: SessionRevokedReason | null;
  userAgent: string | null;
  ipAddress: string | null;
};

export type ClientInfo = {
  userAgent: string | null;
  ipAddress: string | null;
};

export type NewSession = {
  userId: string;
  remember: boolean;
  client: ClientInfo;
  createdAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
};
