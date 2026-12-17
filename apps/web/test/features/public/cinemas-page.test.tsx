import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useParams } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CinemaPublic } from '@/api/generated/model';
import { CinemasPage } from '@/features/public/cinemas-page';
import { createTestQueryClient } from '../../render';

const cinemasFixture: CinemaPublic[] = [
  {
    id: 'c1',
    name: 'CTS Landmark 81',
    slug: 'cts-landmark-81',
    streetAddress: '720A Dien Bien Phu',
    ward: 'Ward 22, Binh Thanh',
    province: 'Ho Chi Minh City',
    phone: '028 3899 8888',
  },
  {
    id: 'c2',
    name: 'CTS Royal City',
    slug: 'cts-royal-city',
    streetAddress: '72A Nguyen Trai',
    ward: 'Thuong Dinh, Thanh Xuan',
    province: 'Hanoi',
    phone: null,
  },
  {
    id: 'c3',
    name: 'CTS Han River',
    slug: 'cts-han-river',
    streetAddress: '12 Bach Dang',
    ward: 'Hai Chau 1',
    province: 'Da Nang',
    phone: '0236 388 9999',
  },
];

function cinemaPageResponse(
  data: CinemaPublic[],
  meta: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
    hasNextPage?: boolean;
    hasPreviousPage?: boolean;
  } = {},
) {
  const page = meta.page ?? 1;
  const limit = meta.limit ?? 12;
  const total = meta.total ?? data.length;
  const totalPages = meta.totalPages ?? Math.max(1, Math.ceil(total / limit));
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: meta.hasNextPage ?? page < totalPages,
        hasPreviousPage: meta.hasPreviousPage ?? page > 1,
      },
      message: 'OK',
      timestamp: '2026-12-17T00:00:00Z',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function CinemaDetailProbe() {
  const { slug } = useParams();
  return <h1>Cinema Detail: {slug}</h1>;
}

function renderCinemasRouter(initialEntry = '/cinemas') {
  const router = createMemoryRouter(
    [
      { path: '/cinemas', element: <CinemasPage /> },
      { path: '/cinemas/:slug', element: <CinemaDetailProbe /> },
    ],
    { initialEntries: [initialEntry] },
  );

  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return router;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('CinemasPage', () => {
  it('queries /catalog/cinemas with search and pagination params, resets page on filter change, and restores state on Back', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        requestedUrls.push(input);
        const url = new URL(input, 'http://localhost');
        const limit = Number(url.searchParams.get('limit') ?? '12');
        if (limit === 100) {
          return Promise.resolve(cinemaPageResponse(cinemasFixture, { limit: 100 }));
        }

        const page = Number(url.searchParams.get('page') ?? '1');
        const q = (url.searchParams.get('q') ?? '').toLowerCase();
        const province = url.searchParams.get('province') ?? '';

        let list = cinemasFixture;
        if (province) list = list.filter((c) => c.province === province);
        if (q) {
          list = list.filter((c) =>
            `${c.name} ${c.streetAddress} ${c.ward} ${c.province}`.toLowerCase().includes(q),
          );
        }

        if (!q && !province) {
          // Simulate 2 pages for default listing
          const pageItems =
            page === 1 ? [cinemasFixture[0], cinemasFixture[1]] : [cinemasFixture[2]];
          return Promise.resolve(
            cinemaPageResponse(pageItems, {
              page,
              limit: 12,
              total: 3,
              totalPages: 2,
              hasNextPage: page === 1,
              hasPreviousPage: page === 2,
            }),
          );
        }

        return Promise.resolve(
          cinemaPageResponse(list, { page, total: list.length, totalPages: 1 }),
        );
      }),
    );

    const router = renderCinemasRouter('/cinemas');

    // Page 1 shows name, address, optional phone, and links to /cinemas/:slug
    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();
    expect(
      screen.getByText('720A Dien Bien Phu, Ward 22, Binh Thanh, Ho Chi Minh City'),
    ).toBeInTheDocument();
    expect(screen.getByText('028 3899 8888')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View details for CTS Landmark 81' })).toHaveAttribute(
      'href',
      '/cinemas/cts-landmark-81',
    );
    // Cinema without phone renders cleanly without a phone element
    const royalCard = screen.getByRole('link', { name: 'View details for CTS Royal City' });
    expect(within(royalCard).queryByText('Contact')).not.toBeInTheDocument();

    // Only public catalog endpoint was called
    expect(requestedUrls.every((url) => url.startsWith('/api/v1/catalog/cinemas'))).toBe(true);

    // Go to page 2 -> URL gets ?page=2
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('CTS Han River')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?page=2');

    // Search resets page back to 1 and puts q on URL
    fireEvent.change(screen.getByLabelText('Search cinemas'), { target: { value: 'Landmark' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?q=Landmark');
    expect(screen.queryByText('CTS Han River')).not.toBeInTheDocument();

    // Browser Back restores page 2 and clears the search box
    await act(async () => {
      await router.navigate(-1);
    });
    expect(await screen.findByText('CTS Han River')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?page=2');
    expect(screen.getByLabelText('Search cinemas')).toHaveValue('');
  });

  it('applies the typed search keyword when changing province, resets page to 1, and restores prior filters on Back', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        requestedUrls.push(input);
        const url = new URL(input, 'http://localhost');
        const limit = Number(url.searchParams.get('limit') ?? '12');
        if (limit === 100) {
          return Promise.resolve(cinemaPageResponse(cinemasFixture, { limit: 100 }));
        }

        const page = Number(url.searchParams.get('page') ?? '1');
        const q = (url.searchParams.get('q') ?? '').toLowerCase();
        const province = url.searchParams.get('province') ?? '';

        let list = cinemasFixture;
        if (province) list = list.filter((c) => c.province === province);
        if (q) {
          list = list.filter((c) =>
            `${c.name} ${c.streetAddress} ${c.ward} ${c.province}`.toLowerCase().includes(q),
          );
        }

        if (!q && !province) {
          const pageItems =
            page === 1 ? [cinemasFixture[0], cinemasFixture[1]] : [cinemasFixture[2]];
          return Promise.resolve(
            cinemaPageResponse(pageItems, {
              page,
              limit: 12,
              total: 3,
              totalPages: 2,
              hasNextPage: page === 1,
              hasPreviousPage: page === 2,
            }),
          );
        }

        return Promise.resolve(
          cinemaPageResponse(list, { page, total: list.length, totalPages: 1 }),
        );
      }),
    );

    const router = renderCinemasRouter('/cinemas?page=2');

    // Starts on page 2 with empty search and All provinces
    expect(await screen.findByText('CTS Han River')).toBeInTheDocument();
    expect(screen.getByLabelText('Search cinemas')).toHaveValue('');

    // Type a keyword without clicking Search, then pick a province
    fireEvent.change(screen.getByLabelText('Search cinemas'), {
      target: { value: '  Landmark  ' },
    });
    fireEvent.click(screen.getByRole('combobox', { name: 'Province' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Ho Chi Minh City' }));

    // URL applies both typed keyword + province and resets page to 1; input and results stay in sync
    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?q=Landmark&province=Ho+Chi+Minh+City');
    expect(screen.getByLabelText('Search cinemas')).toHaveValue('Landmark');
    expect(screen.queryByText('CTS Han River')).not.toBeInTheDocument();
    expect(
      requestedUrls.some(
        (url) =>
          url.includes('q=Landmark') &&
          url.includes('province=Ho+Chi+Minh+City') &&
          url.includes('page=1'),
      ),
    ).toBe(true);

    // Browser Back restores ?page=2, clears the input (no stale draft resurfaced), and restores results
    await act(async () => {
      await router.navigate(-1);
    });
    expect(await screen.findByText('CTS Han River')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?page=2');
    expect(screen.getByLabelText('Search cinemas')).toHaveValue('');
    expect(screen.getByRole('combobox', { name: 'Province' })).toHaveTextContent('All provinces');
    expect(screen.queryByText('CTS Landmark 81')).not.toBeInTheDocument();
  });

  it('shows empty state with Clear filters action when filtered results are empty', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        const url = new URL(input, 'http://localhost');
        const q = url.searchParams.get('q');
        const province = url.searchParams.get('province');
        if (q || province) {
          return Promise.resolve(cinemaPageResponse([], { total: 0, totalPages: 1 }));
        }
        return Promise.resolve(cinemaPageResponse(cinemasFixture));
      }),
    );

    const router = renderCinemasRouter('/cinemas?q=Nowhere&province=Hanoi');

    expect(await screen.findByText('No cinemas match your filters')).toBeInTheDocument();

    const emptySection = screen.getByRole('region', { name: 'No cinemas found' });
    fireEvent.click(within(emptySection).getByRole('button', { name: 'Clear filters' }));

    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
    expect(screen.getByLabelText('Search cinemas')).toHaveValue('');
  });

  it('preserves filters and page when opening a cinema detail and navigating back', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        const url = new URL(input, 'http://localhost');
        const limit = Number(url.searchParams.get('limit') ?? '12');
        if (limit === 100) {
          return Promise.resolve(cinemaPageResponse(cinemasFixture, { limit: 100 }));
        }
        return Promise.resolve(
          cinemaPageResponse([cinemasFixture[0]], {
            page: 2,
            total: 13,
            totalPages: 2,
            hasNextPage: false,
            hasPreviousPage: true,
          }),
        );
      }),
    );

    const router = renderCinemasRouter('/cinemas?q=Landmark&province=Ho+Chi+Minh+City&page=2');

    const cardLink = await screen.findByRole('link', { name: 'View details for CTS Landmark 81' });
    fireEvent.click(cardLink);

    expect(
      await screen.findByRole('heading', { name: 'Cinema Detail: cts-landmark-81' }),
    ).toBeInTheDocument();

    await act(async () => {
      await router.navigate(-1);
    });

    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/cinemas');
    expect(router.state.location.search).toBe('?q=Landmark&province=Ho+Chi+Minh+City&page=2');
    expect(screen.getByLabelText('Search cinemas')).toHaveValue('Landmark');
  });

  it('shows loading skeleton while fetching and allows retrying when the catalog API fails', async () => {
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string) => {
        const url = new URL(input, 'http://localhost');
        if (url.searchParams.get('limit') === '100') {
          return Promise.resolve(cinemaPageResponse(cinemasFixture, { limit: 100 }));
        }
        attempts += 1;
        if (attempts === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ success: false, code: 'SERVICE_UNAVAILABLE', message: 'Down' }),
              { status: 503, headers: { 'content-type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(cinemaPageResponse([cinemasFixture[0]]));
      }),
    );

    renderCinemasRouter('/cinemas');

    expect(screen.getByLabelText('Loading cinemas')).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The service is temporarily unavailable. Please try again later.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('CTS Landmark 81')).toBeInTheDocument();
  });
});
