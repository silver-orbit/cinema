import type { AuthContext } from '@/common/auth';
import { auditContext } from '@/modules/audit-logs';
import { SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { MovieVersionsService } from '../services/movie-versions.service';
import {
  toMovieVersionDto,
  type MovieVersionResponse,
  type UpdateMovieVersionBody,
} from './movie-versions.dto';

export class AdminMovieVersionsController {
  constructor(private readonly versions: MovieVersionsService) {}

  async update(
    id: string,
    body: UpdateMovieVersionBody,
    auth: AuthContext,
    req: Request,
  ): Promise<MovieVersionResponse> {
    const version = await this.versions.update(id, body, auditContext(auth, req));
    return SuccessResponse.of(toMovieVersionDto(version));
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.versions.delete(id, auditContext(auth, req));
  }
}
