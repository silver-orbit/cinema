// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteError } from '@/features/public/route-error';
import { routes } from '@/routes';

function renderAt(path: string, routeList: RouteObject[] = routes) {
  const router = createMemoryRouter(routeList, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('routes', () => {
  it('lazy loads the home page in the main layout', async () => {
    renderAt('/');

    expect(await screen.findByRole('heading', { name: 'Book Movie Tickets' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cinema' })).toHaveAttribute('href', '/');
  });

  it('renders the sign-in page in the auth layout', async () => {
    renderAt('/login');

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();
  });

  it.each([
    ['/admin', 'Cinema Administration'],
    ['/staff', 'Ticket Check-In'],
  ])('renders the layout at %s', (path, heading) => {
    renderAt(path);

    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
  });

  it('renders the not found page for unknown paths', () => {
    renderAt('/nope/deeper');

    expect(screen.getByRole('heading', { name: 'Page Not Found' })).toBeInTheDocument();
  });

  it('renders the error page when a route throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => {
      throw new Error('boom');
    };
    renderAt('/', [{ path: '/', Component: Broken, ErrorBoundary: RouteError }]);

    expect(screen.getByRole('heading', { name: 'Something Went Wrong' })).toBeInTheDocument();
  });
});
