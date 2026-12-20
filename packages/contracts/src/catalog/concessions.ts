export const CONCESSION_TYPES = ['food', 'drink', 'combo'] as const;
export type ConcessionType = (typeof CONCESSION_TYPES)[number];
