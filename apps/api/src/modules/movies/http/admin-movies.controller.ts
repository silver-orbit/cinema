import type { AuthContext } from '@/common/auth';
import { auditContext } from '@/modules/audit-logs';
import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { Request } from 'express';
import type { MovieVersionsService } from '../services/movie-versions.service';
import type { MoviesService } from '../services/movies.service';
import {
  toMovieVersionDto,
  type CreateMovieVersionBody,
  type ListMovieVersionsQuery,
  type MovieVersionPageResponse,
  type MovieVersionResponse,
} from './movie-versions.dto';
import {
  toMovieAdminDto,
  type CreateMovieBody,
  type ListMoviesQuery,
  type MovieAdminPageResponse,
  type MovieAdminResponse,
  type UpdateMovieBody,
} from './movies.dto';

export class AdminMoviesController {
  constructor(
    private readonly movies: MoviesService,
    private readonly versions: MovieVersionsService,
  ) {}

  async list(query: ListMoviesQuery): Promise<MovieAdminPageResponse> {
    const page = await this.movies.list(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toMovieAdminDto) });
  }

  async get(id: string): Promise<MovieAdminResponse> {
    return SuccessResponse.of(toMovieAdminDto(await this.movies.get(id)));
  }

  async create(
    body: CreateMovieBody,
    auth: AuthContext,
    req: Request,
  ): Promise<MovieAdminResponse> {
    return SuccessResponse.of(
      toMovieAdminDto(await this.movies.create(body, auditContext(auth, req))),
    );
  }

  async update(
    id: string,
    body: UpdateMovieBody,
    auth: AuthContext,
    req: Request,
  ): Promise<MovieAdminResponse> {
    const movie = await this.movies.update(id, body, auditContext(auth, req));
    return SuccessResponse.of(toMovieAdminDto(movie));
  }

  async publish(id: string, auth: AuthContext, req: Request): Promise<MovieAdminResponse> {
    return SuccessResponse.of(
      toMovieAdminDto(await this.movies.publish(id, auditContext(auth, req))),
    );
  }

  async archive(id: string, auth: AuthContext, req: Request): Promise<MovieAdminResponse> {
    return SuccessResponse.of(
      toMovieAdminDto(await this.movies.archive(id, auditContext(auth, req))),
    );
  }

  async delete(id: string, auth: AuthContext, req: Request): Promise<void> {
    await this.movies.delete(id, auditContext(auth, req));
  }

  async listVersions(
    movieId: string,
    query: ListMovieVersionsQuery,
  ): Promise<MovieVersionPageResponse> {
    const page = await this.versions.list(movieId, query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toMovieVersionDto) });
  }

  async createVersion(
    movieId: string,
    body: CreateMovieVersionBody,
    auth: AuthContext,
    req: Request,
  ): Promise<MovieVersionResponse> {
    const version = await this.versions.create(movieId, body, auditContext(auth, req));
    return SuccessResponse.of(toMovieVersionDto(version));
  }
}
