export const LOCK_MODES = { SHARE: 'share', UPDATE: 'update' } as const;
export type LockMode = (typeof LOCK_MODES)[keyof typeof LOCK_MODES];
