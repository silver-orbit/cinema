import { FilmIcon } from 'lucide-react';
import type { AdminModule, AdminRoute } from '@/features/admin/admin-module';
import { tKey } from '@/i18n';

export const moviesModule: AdminModule = {
  path: 'movies',
  label: tKey('Movies', 'admin'),
  description: tKey('Create, edit, publish and archive movies in the catalog.', 'admin'),
  icon: FilmIcon,
  permission: 'movies:read',
  lazy: () =>
    import('@/features/movies/admin-movies-page').then((m) => ({
      Component: m.MoviesPage,
    })),
};

export const movieNewRoute: AdminRoute = {
  path: 'movies/new',
  label: tKey('New movie', 'admin'),
  permission: 'movies:manage',
  lazy: () =>
    import('@/features/movies/movie-new-page').then((m) => ({
      Component: m.MovieNewPage,
    })),
};

export const movieDetailRoute: AdminRoute = {
  path: 'movies/:id',
  label: tKey('Movie details', 'admin'),
  permission: 'movies:read',
  lazy: () =>
    import('@/features/movies/movie-detail-page').then((m) => ({
      Component: m.MovieDetailPage,
    })),
};

export const movieVersionsRoute: AdminRoute = {
  path: 'movies/:id/versions',
  label: tKey('Movie versions', 'admin'),
  permission: 'movie-versions:read',
  lazy: () =>
    import('@/features/movies/movie-versions-page').then((m) => ({
      Component: m.MovieVersionsPage,
    })),
};
