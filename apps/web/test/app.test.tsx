// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '@/app';

afterEach(cleanup);

describe('App', () => {
  it('renders the home heading', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Book Movie Tickets' })).toBeInTheDocument();
  });
});
