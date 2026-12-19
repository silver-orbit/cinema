import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes, useParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CinemaPublicDetail, ShowtimePublic } from '@/api/generated/model';
import { CinemaDetailPage } from '@/features/public/cinema-detail-page';
import { CINEMA_A, cinemaContextShowtimes } from '../../fixtures/showtimes';
import { renderWithProviders } from '../../render';

// Fixed "today": 2026-06-15 10:00 Vietnam.
const NOW = new Date('2026-06-15T03:00:00Z');

function makeCinemaDetail(overrides: Partial<CinemaPublicDetail> = {}): CinemaPublicDetail {
  return {
    id: CINEMA_A.id,
    slug: CINEMA_A.slug,
    name: CINEMA_A.name,
    streetAddress: '720A Dien Bien Phu',
    ward: 'Ward 22',
    province: 'Ho Chi Minh City',
    phone: '028 3899 9999',
    rooms: [
      {
        id: 'room-1',
        name: 'Hall 1',
        experiences: ['IMAX'],
        supports3D: true,
      },
      {
        id: 'room-2',
        name: 'Hall 2',
        experiences: ['STANDARD'],
        supports3D: false,
      },
    ],
    ...overrides,
  };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const showtimesPage = (items: ShowtimePublic[]) =>
  jsonResponse({
    success: true,
    data: items,
    meta: { page: 1, limit: 100, total: items.length, totalPages: 1 },
    message: 'OK',
    timestamp: '2026-06-15T00:00:00Z',
  });

function SeatSelectionProbe() {
  const { id } = useParams();
  return <h1>Seat selection for {id}</h1>;
}

const renderPage = (path = `/cinemas/${CINEMA_A.slug}`) =>
  renderWithProviders(
    <Routes>
      <Route path="/cinemas/:slug" element={<CinemaDetailPage />} />
      <Route path="/cinemas" element={<h1>Cinemas list</h1>} />
      <Route path="/showtimes/:id/seats" element={<SeatSelectionProbe />} />
      <Route path="/movies/:slug" element={<h1>Movie detail</h1>} />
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

describe('CinemaDetailPage', () => {
  it('fetches cinema by direct slug, displays address/contact/rooms, passes cinemaId to ScreeningSelector, and navigates to seat selection', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        calls.push(url);
        if (url.includes(`/catalog/cinemas/${CINEMA_A.slug}`)) {
          return Promise.resolve(
            jsonResponse({ success: true, data: makeCinemaDetail(), message: 'OK' }),
          );
        }
        if (url.includes('/catalog/showtimes')) {
          return Promise.resolve(showtimesPage(cinemaContextShowtimes));
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      }),
    );

    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'CTS Central' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ho Chi Minh City')).toBeInTheDocument();
    expect(screen.getByText('720A Dien Bien Phu, Ward 22, Ho Chi Minh City')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '028 3899 9999' })).toHaveAttribute(
      'href',
      'tel:02838999999',
    );
    expect(screen.getByText('Hall 1')).toBeInTheDocument();
    expect(screen.getByText('Hall 2')).toBeInTheDocument();
    expect(screen.getByText('2D / 3D')).toBeInTheDocument();
    expect(screen.getByText('IMAX')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to cinemas' })).toHaveAttribute(
      'href',
      '/cinemas',
    );

    // ScreeningSelector hides the cinema dropdown when cinemaId is fixed and groups by movie.
    expect(screen.queryByRole('combobox', { name: 'Cinema' })).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Stellar Odyssey' })).toHaveAttribute(
      'href',
      '/movies/stellar-odyssey',
    );
    expect(screen.getByRole('link', { name: 'Winter Echoes' })).toHaveAttribute(
      'href',
      '/movies/winter-echoes',
    );

    // Passes the exact cinemaId returned by /catalog/cinemas/:slug and never calls admin /cinemas.
    const showtimeUrl = calls.find((u) => u.includes('/catalog/showtimes'))!;
    expect(new URL(showtimeUrl, 'http://localhost').searchParams.get('cinemaId')).toBe(CINEMA_A.id);
    expect(calls.some((u) => u.includes('/catalog/cinemas?'))).toBe(false);

    // Clicking an on-sale screening time navigates to /showtimes/:id/seats via router.
    const seatLink = screen.getByRole('link', { name: /Book 19:45.*Stellar Odyssey/i });
    expect(seatLink).toHaveAttribute('href', '/showtimes/st-4/seats');
    fireEvent.click(seatLink);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Seat selection for st-4' }),
    ).toBeInTheDocument();
  });

  it('keeps address, contact, and auditoriums visible when the cinema has no showtimes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes(`/catalog/cinemas/${CINEMA_A.slug}`)) {
          return Promise.resolve(
            jsonResponse({ success: true, data: makeCinemaDetail(), message: 'OK' }),
          );
        }
        return Promise.resolve(showtimesPage([]));
      }),
    );

    renderPage();

    expect(await screen.findByText('No showtimes on this date.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'CTS Central' })).toBeInTheDocument();
    expect(screen.getByText('720A Dien Bien Phu, Ward 22, Ho Chi Minh City')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '028 3899 9999' })).toBeInTheDocument();
    expect(screen.getByText('Hall 1')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Cinema not found' })).not.toBeInTheDocument();
  });

  it('keeps cinema details visible while showtimes are loading and when showtimes fail and retry', async () => {
    let showtimeAttempt = 0;
    let resolveFirstShowtimes!: (value: Response) => void;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes(`/catalog/cinemas/${CINEMA_A.slug}`)) {
          return Promise.resolve(
            jsonResponse({ success: true, data: makeCinemaDetail(), message: 'OK' }),
          );
        }
        showtimeAttempt += 1;
        if (showtimeAttempt === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirstShowtimes = resolve;
          });
        }
        return Promise.resolve(showtimesPage(cinemaContextShowtimes));
      }),
    );

    renderPage();

    // Cinema info renders immediately even while showtimes are still pending.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'CTS Central' }),
    ).toBeInTheDocument();
    expect(screen.getByText('720A Dien Bien Phu, Ward 22, Ho Chi Minh City')).toBeInTheDocument();
    expect(document.querySelector('#showtimes [aria-busy="true"]')).toBeInTheDocument();

    // Fail first showtimes request -> cinema info remains visible and Retry works.
    resolveFirstShowtimes(
      jsonResponse(
        { success: false, code: 'SERVICE_UNAVAILABLE', message: 'Upstream unavailable' },
        503,
      ),
    );
    expect(
      await screen.findByText('The service is temporarily unavailable. Please try again later.'),
    ).toBeInTheDocument();
    expect(screen.getByText('720A Dien Bien Phu, Ward 22, Ho Chi Minh City')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Stellar Odyssey' })).toBeInTheDocument();
  });

  it('shows Cinema not found on 404 CINEMA.NOT_FOUND without requesting showtimes', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        calls.push(url);
        return Promise.resolve(
          jsonResponse(
            { success: false, code: 'CINEMA.NOT_FOUND', message: 'Cinema does not exist' },
            404,
          ),
        );
      }),
    );

    renderPage('/cinemas/hidden-or-missing-cinema');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Cinema not found' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to cinemas' })).toHaveAttribute(
      'href',
      '/cinemas',
    );
    expect(calls.some((u) => u.includes('/catalog/showtimes'))).toBe(false);
  });

  it('treats an overlong slug as not found without calling the API', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderPage(`/cinemas/${'a'.repeat(201)}`);

    expect(screen.getByRole('heading', { level: 1, name: 'Cinema not found' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows a retryable error alert when cinema detail fails with a transient error', async () => {
    let attempt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes('/catalog/showtimes')) {
          return Promise.resolve(showtimesPage([]));
        }
        attempt += 1;
        if (attempt === 1) {
          return Promise.resolve(
            jsonResponse({ success: false, code: 'SERVICE_UNAVAILABLE', message: 'Down' }, 503),
          );
        }
        return Promise.resolve(
          jsonResponse({ success: true, data: makeCinemaDetail(), message: 'OK' }),
        );
      }),
    );

    renderPage();

    expect(screen.getByRole('status', { name: 'Loading cinema details' })).toBeInTheDocument();
    expect(
      await screen.findByText('The service is temporarily unavailable. Please try again later.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'CTS Central' })).toBeInTheDocument();
    });
  });

  it('renders graceful fallbacks when phone and public auditoriums are empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL | Request) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url.includes(`/catalog/cinemas/${CINEMA_A.slug}`)) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: makeCinemaDetail({ phone: null, rooms: [] }),
              message: 'OK',
            }),
          );
        }
        return Promise.resolve(showtimesPage([]));
      }),
    );

    renderPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'CTS Central' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Not provided')).toBeInTheDocument();
    expect(
      screen.getByText('No public auditorium details are listed for this cinema yet.'),
    ).toBeInTheDocument();
  });
});
