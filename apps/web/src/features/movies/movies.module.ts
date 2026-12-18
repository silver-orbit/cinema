import { FilmIcon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';

export const moviesModule: AdminModule = {
  path: 'movies',
  label: 'Movies',
  description: 'Create, edit, publish and archive movies in the catalog.',
  icon: FilmIcon,
  permission: 'movies:read',
  lazy: () =>
    import('@/features/movies/admin-movies-page').then((m) => ({
      Component: m.MoviesPage,
    })),
};

export const movieNewRoute: AdminRoute = {
  path: 'movies/new',
  label: 'New movie',
  permission: 'movies:manage',
  lazy: () =>
    import('@/features/movies/movie-new-page').then((m) => ({
      Component: m.MovieNewPage,
    })),
};

export const movieDetailRoute: AdminRoute = {
  path: 'movies/:id',
  label: 'Movie details',
  permission: 'movies:read',
  lazy: () =>
    import('@/features/movies/movie-detail-page').then((m) => ({
      Component: m.MovieDetailPage,
    })),
};

export const movieVersionsRoute: AdminRoute = {
  path: 'movies/:id/versions',
  label: 'Movie versions',
  permission: 'movie-versions:read',
  lazy: () =>
    import('@/features/movies/movie-versions-page').then((m) => ({
      Component: m.MovieVersionsPage,
    })),
};
