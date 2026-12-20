import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { MovieImportsService } from '../services/movie-imports.service';
import {
  toTmdbMovieDraftDto,
  toTmdbMovieSummaryDto,
  type SearchTmdbMoviesQuery,
  type TmdbMovieDraftResponse,
  type TmdbMoviePageResponse,
  type TmdbMovieQuery,
} from './movie-imports.dto';

export class AdminMovieImportsController {
  constructor(private readonly imports: MovieImportsService) {}

  async search(query: SearchTmdbMoviesQuery): Promise<TmdbMoviePageResponse> {
    const page = await this.imports.search(query);
    return PaginatedResponse.of({ ...page, items: page.items.map(toTmdbMovieSummaryDto) });
  }

  async get(tmdbId: number, { language }: TmdbMovieQuery): Promise<TmdbMovieDraftResponse> {
    const movie = await this.imports.get(tmdbId, language);
    return SuccessResponse.of(toTmdbMovieDraftDto(movie));
  }
}
