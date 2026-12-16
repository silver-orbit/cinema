import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { AuthContext } from '@/common/auth';
import type { AuditContext } from '@/modules/audit-logs';
import type { MovieVersionsService } from '../services/movie-versions.service';
import {
  toMovieVersionDto,
  type CreateMovieVersionBody,
  type ListMovieVersionsQuery,
  type MovieVersionPageResponse,
  type MovieVersionResponse,
  type UpdateMovieVersionBody,
} from './movie-versions.dto';

function auditContext({ userId }: AuthContext, req: Request): AuditContext {
  return { actorId: userId, ipAddress: req.ip, requestId: req.id ? String(req.id) : undefined };
}

export class MovieVersionsController {
  constructor(private readonly versions: MovieVersionsService) {}

  async list(movieId: string, query: ListMovieVersionsQuery): Promise<MovieVersionPageResponse> {
    const page = await this.versions.list(movieId, query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toMovieVersionDto) });
  }

  async create(
    movieId: string,
    body: CreateMovieVersionBody,
    auth: AuthContext,
    req: Request,
  ): Promise<MovieVersionResponse> {
    const version = await this.versions.create(movieId, body, auditContext(auth, req));
    return SuccessResponse.of(toMovieVersionDto(version));
  }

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
