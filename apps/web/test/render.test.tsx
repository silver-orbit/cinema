import { useQuery } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { Link, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from './render';

function Greeting() {
  const { pathname } = useLocation();
  const { data } = useQuery({ queryKey: ['name'], queryFn: () => Promise.resolve('An') });
  return (
    <p>
      Hello {data ?? '…'} at {pathname} <Link to="/movies">Movies</Link>
    </p>
  );
}

describe('renderWithProviders', () => {
  it('gives components a query client and a router', async () => {
    renderWithProviders(<Greeting />, { path: '/home' });

    expect(await screen.findByText(/Hello An at \/home/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Movies' })).toHaveAttribute('href', '/movies');
  });
});
