export const SERVICE_NAMES = ['api', 'payment', 'notification'] as const;
export type ServiceName = (typeof SERVICE_NAMES)[number];
