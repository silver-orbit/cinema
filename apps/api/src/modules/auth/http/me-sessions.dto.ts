import { successResponseSchema } from '@/common/responses';
import { z } from '@/openapi/zod';
import type { AuthSession } from '../model/auth.model';
import { parseDeviceName } from '../services/user-agent';

export const sessionDtoSchema = z
  .object({
    id: z.uuid(),
    device: z.string().openapi({ example: 'Chrome on Windows' }),
    ipAddress: z.string().nullable(),
    createdAt: z.iso.datetime(),
    lastUsedAt: z.iso.datetime(),
    current: z.boolean(),
  })
  .openapi('Session');
export type SessionDto = z.infer<typeof sessionDtoSchema>;

export const sessionsResponseSchema = successResponseSchema(
  z.array(sessionDtoSchema),
  'SessionsResponse',
);
export type SessionsResponse = z.infer<typeof sessionsResponseSchema>;

export function toSessionDto(session: AuthSession, currentSessionId: string): SessionDto {
  return {
    id: session.id,
    device: parseDeviceName(session.userAgent),
    ipAddress: session.ipAddress,
    createdAt: session.createdAt.toISOString(),
    lastUsedAt: session.lastRefreshedAt.toISOString(),
    current: session.id === currentSessionId,
  };
}
