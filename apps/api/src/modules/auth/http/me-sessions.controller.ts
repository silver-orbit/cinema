import { SuccessResponse } from '@repo/contracts';
import type { AuthContext } from '@/common/auth';
import type { SessionsService } from '../services/sessions.service';
import { toSessionDto, type SessionsResponse } from './me-sessions.dto';

export class MeSessionsController {
  constructor(private readonly sessions: SessionsService) {}

  async list({ userId, sessionId }: AuthContext): Promise<SessionsResponse> {
    const active = await this.sessions.list(userId);
    return SuccessResponse.of(active.map((session) => toSessionDto(session, sessionId)));
  }

  async revoke(
    { userId, sessionId: currentSessionId }: AuthContext,
    sessionId: string,
  ): Promise<void> {
    await this.sessions.revoke({ userId, sessionId, currentSessionId });
  }
}
