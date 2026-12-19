import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShowtimesPage } from '@/features/showtimes/showtimes-page';
import { movieContextShowtimes } from '../../fixtures/showtimes';
import { renderWithProviders } from '../../render';

const NOW = new Date('2026-06-15T03:00:00Z');

function emptyPage() {
  return new Response(
    JSON.stringify({
      success: true,
      data: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
      message: 'OK',
      timestamp: '2026-06-15T00:00:00Z',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

const failPage = () =>
  new Response(JSON.stringify({ success: false, code: 'X', message: 'Downstream error' }), {
    status: 503,
    headers: { 'content-type': 'application/json' },
  });

function stubShowtimes(handler: (url: URL) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((input: string | URL | Request) => {
      const url = new URL(
        typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
        'http://localhost',
      );
      return Promise.resolve(handler(url));
    }),
  );
}

const renderPage = (path = '/showtimes') =>
  renderWithProviders(
    <Routes>
      <Route path="*" element={<ShowtimesPage />} />
    </Routes>,
    { path },
  );

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ShowtimesPage', () => {
  it('shows the heading, description and chain-wide selector', async () => {
    stubShowtimes(() => emptyPage());
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Showtimes' })).toBeInTheDocument();
    expect(screen.getByText(/across all CTS Cinema locations/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Show dates' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Time' })).toBeInTheDocument();
  });

  it('shows a loading skeleton, then an error with Try again', async () => {
    let fail = true;
    stubShowtimes(() => (fail ? failPage() : emptyPage()));
    renderPage();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No showtimes on this date.')).toBeInTheDocument();
  });

  it('shows the empty state with Clear filters when a cinema filter matches nothing', async () => {
    const calls: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL | Request) => {
        const url = new URL(
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
          'http://localhost',
        );
        calls.push(url);
        if (url.pathname === '/api/v1/catalog/cinemas') {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                success: true,
                data: movieContextShowtimes.map((s) => s.cinema).slice(0, 1),
                meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
                message: 'OK',
                timestamp: '2026-06-15T00:00:00Z',
              }),
              { status: 200, headers: { 'content-type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(emptyPage());
      }),
    );
    renderPage('/showtimes?cinema=11111111-1111-1111-1111-111111111111');

    expect(await screen.findByText('No showtimes on this date.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => {
      const showtime = calls.filter((u) => u.pathname === '/api/v1/catalog/showtimes').at(-1);
      expect(showtime!.searchParams.get('cinemaId')).toBeNull();
    });
  });
});
