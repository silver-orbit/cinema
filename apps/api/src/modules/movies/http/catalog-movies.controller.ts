import { PaginatedResponse, SuccessResponse } from '@repo/contracts';
import type { CatalogMoviesService } from '../services/catalog-movies.service';
import {
  toMovieCardDto,
  toMovieDetailDto,
  toMovieSuggestionDto,
  type CatalogMovieSuggestionsQuery,
  type ListCatalogMoviesQuery,
  type MovieCardPageResponse,
  type MovieDetailResponse,
  type MovieSuggestionsResponse,
} from './catalog-movies.dto';

export class CatalogMoviesController {
  constructor(private readonly movies: CatalogMoviesService) {}

  async list({ q, ...query }: ListCatalogMoviesQuery): Promise<MovieCardPageResponse> {
    const { today, ...page } = await this.movies.list({ ...query, q: q || undefined });
    return PaginatedResponse.of({
      ...page,
      items: page.items.map((movie) => toMovieCardDto(movie, today)),
    });
  }

  async suggestions({ q, limit }: CatalogMovieSuggestionsQuery): Promise<MovieSuggestionsResponse> {
    const movies = await this.movies.suggestions(q, limit);
    return SuccessResponse.of(movies.map(toMovieSuggestionDto));
  }

  async get(slug: string): Promise<MovieDetailResponse> {
    const { movie, formats, today } = await this.movies.get(slug);
    return SuccessResponse.of(toMovieDetailDto(movie, formats, today));
  }
}
